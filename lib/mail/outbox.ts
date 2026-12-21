import type { Db } from "../db";
import type { Mail, Mailer } from "./mailer";

export const MAX_ATTEMPTS = 5;
// Wait after the 1st, 2nd, 3rd and 4th failed attempt; the 5th failure gives up.
const BACKOFF_SECONDS = [60, 300, 1800, 7200];
// While a mail is being sent its row is leased, so a second drainer (another process,
// or the timer) does not send it twice. If the sender dies, the row becomes due again.
const LEASE_SECONDS = 300;
const BATCH_SIZE = 20;
const KEEP_SENT_DAYS = 7;
const KEEP_FAILED_DAYS = 30;

const plusSeconds = (d: Date, s: number) =>
  new Date(d.getTime() + s * 1000).toISOString();
const minusDays = (d: Date, days: number) =>
  new Date(d.getTime() - days * 86_400_000).toISOString();

// Call inside the transaction that causes the mail: the row is committed or rolled back
// together with the change, so an email is never lost and never sent for a rolled-back change.
export function enqueueMail(db: Db, mail: Mail, now: Date = new Date()): void {
  db.prepare(
    "INSERT INTO outbox (to_email, subject, body, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(mail.to, mail.subject, mail.text, now.toISOString(), now.toISOString());
}

interface OutboxRow {
  id: number;
  to_email: string;
  subject: string;
  body: string;
  attempts: number;
}

function claimDue(db: Db, now: Date): OutboxRow[] {
  return db
    .transaction((): OutboxRow[] => {
      const rows = db
        .prepare(
          "SELECT id, to_email, subject, body, attempts FROM outbox WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY id LIMIT ?",
        )
        .all(now.toISOString(), BATCH_SIZE) as OutboxRow[];
      const lease = db.prepare(
        "UPDATE outbox SET next_attempt_at = ? WHERE id = ?",
      );
      for (const r of rows) lease.run(plusSeconds(now, LEASE_SECONDS), r.id);
      return rows;
    })
    .immediate();
}

export interface DrainResult {
  sent: number;
  retrying: number;
  failed: number;
}

// Sends every due mail once. Failures are rescheduled with backoff; after MAX_ATTEMPTS the
// mail is parked as 'failed'. Only an error code is stored: mail-server messages can contain addresses.
export async function drainOutbox(
  db: Db,
  mailer: Mailer,
  now: () => Date = () => new Date(),
): Promise<DrainResult> {
  const result: DrainResult = { sent: 0, retrying: 0, failed: 0 };

  for (const row of claimDue(db, now())) {
    try {
      await mailer.send({
        to: row.to_email,
        subject: row.subject,
        text: row.body,
        // Same id on every retry of this row. SMTP cannot promise exactly-once delivery
        // (a crash after the server accepted the mail but before we record it re-sends),
        // but a stable Message-ID lets mail systems and clients drop the duplicate.
        messageId: `<outbox-${row.id}@seats.local>`,
      });
      db.prepare(
        "UPDATE outbox SET status = 'sent', attempts = ?, sent_at = ? WHERE id = ?",
      ).run(row.attempts + 1, now().toISOString(), row.id);
      result.sent++;
    } catch (e) {
      const attempts = row.attempts + 1;
      const code = (e as { code?: unknown } | null)?.code;
      const lastError = typeof code === "string" ? code : "SEND_FAILED";
      if (attempts >= MAX_ATTEMPTS) {
        db.prepare(
          "UPDATE outbox SET status = 'failed', attempts = ?, last_error = ? WHERE id = ?",
        ).run(attempts, lastError, row.id);
        result.failed++;
      } else {
        db.prepare(
          "UPDATE outbox SET attempts = ?, next_attempt_at = ?, last_error = ? WHERE id = ?",
        ).run(
          attempts,
          plusSeconds(now(), BACKOFF_SECONDS[attempts - 1]),
          lastError,
          row.id,
        );
        result.retrying++;
      }
    }
  }

  // Bodies contain secret links, so do not keep old mail around.
  db.prepare("DELETE FROM outbox WHERE status = 'sent' AND sent_at < ?").run(
    minusDays(now(), KEEP_SENT_DAYS),
  );
  db.prepare(
    "DELETE FROM outbox WHERE status = 'failed' AND created_at < ?",
  ).run(minusDays(now(), KEEP_FAILED_DAYS));
  return result;
}

// At most one drain runs per process at a time; a request that arrives meanwhile asks for one more pass.
let draining = false;
let again = false;

export async function drainSoon(db: Db, mailer: Mailer): Promise<void> {
  if (draining) {
    again = true;
    return;
  }
  draining = true;
  try {
    do {
      again = false;
      await drainOutbox(db, mailer);
    } while (again);
  } catch (e) {
    console.error("Outbox drain failed", {
      code: (e as { code?: string })?.code ?? "UNKNOWN",
    });
  } finally {
    draining = false;
  }
}
