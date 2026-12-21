import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../lib/db";
import type { Mail, Mailer } from "../lib/mail/mailer";
import { drainOutbox, enqueueMail, MAX_ATTEMPTS } from "../lib/mail/outbox";

let db: Db;
let clock: number;
const now = () => new Date(clock);
const mail = (n: number): Mail => ({
  to: `u${n}@example.com`,
  subject: `S${n}`,
  text: `Body ${n}`,
});

function recorder(failWith?: () => unknown) {
  const sent: Mail[] = [];
  const mailer: Mailer = {
    async send(m) {
      const err = failWith?.();
      if (err) throw err;
      sent.push(m);
    },
  };
  return { sent, mailer };
}

const row = () =>
  db
    .prepare("SELECT status, attempts, last_error AS lastError FROM outbox")
    .get();

beforeEach(() => {
  db = openDb(":memory:");
  clock = Date.parse("2027-01-01T00:00:00.000Z");
});

describe("outbox", () => {
  it("sends queued mail once, oldest first, and does not send it again", async () => {
    const { sent, mailer } = recorder();
    enqueueMail(db, mail(1), now());
    enqueueMail(db, mail(2), now());

    const first = await drainOutbox(db, mailer, now);
    const second = await drainOutbox(db, mailer, now);

    expect(first).toEqual({ sent: 2, retrying: 0, failed: 0 });
    expect(second).toEqual({ sent: 0, retrying: 0, failed: 0 });
    expect(sent.map((m) => m.subject)).toEqual(["S1", "S2"]);
  });

  it("does not leave a row behind when the transaction that queued it rolls back", () => {
    expect(() =>
      db.transaction(() => {
        enqueueMail(db, mail(1), now());
        throw new Error("change failed");
      })(),
    ).toThrow("change failed");
    expect(db.prepare("SELECT COUNT(*) AS n FROM outbox").get()).toEqual({
      n: 0,
    });
  });

  it("retries a failed mail after 1, 5, 30 and 120 minutes, then gives up", async () => {
    const { mailer } = recorder(() => ({
      code: "ECONNECTION",
      message: "to user@secret.example",
    }));
    enqueueMail(db, mail(1), now());
    const waits = [60, 300, 1800, 7200];

    for (let attempt = 0; attempt < MAX_ATTEMPTS - 1; attempt++) {
      expect(await drainOutbox(db, mailer, now)).toEqual({
        sent: 0,
        retrying: 1,
        failed: 0,
      });
      // Not due yet: nothing is tried one second early.
      clock += (waits[attempt] - 1) * 1000;
      expect(await drainOutbox(db, mailer, now)).toEqual({
        sent: 0,
        retrying: 0,
        failed: 0,
      });
      clock += 1000;
    }
    expect(await drainOutbox(db, mailer, now)).toEqual({
      sent: 0,
      retrying: 0,
      failed: 1,
    });

    expect(row()).toEqual({
      status: "failed",
      attempts: MAX_ATTEMPTS,
      lastError: "ECONNECTION",
    });
    clock += (365 * 86_400_000) / 100;
    expect(await drainOutbox(db, mailer, now)).toEqual({
      sent: 0,
      retrying: 0,
      failed: 0,
    });
  });

  it("sends every retry of a mail with the same Message-ID, and different mails with different ones", async () => {
    const ids: (string | undefined)[] = [];
    let fail = true;
    const mailer: Mailer = {
      async send(m) {
        ids.push(m.messageId);
        if (fail && m.to === "u1@example.com") throw new Error("down");
      },
    };
    enqueueMail(db, mail(1), now());
    enqueueMail(db, mail(2), now());

    await drainOutbox(db, mailer, now); // mail 1 fails, mail 2 goes out
    fail = false;
    clock += 61_000;
    await drainOutbox(db, mailer, now); // mail 1 retried

    expect(ids).toEqual([
      "<outbox-1@seats.local>",
      "<outbox-2@seats.local>",
      "<outbox-1@seats.local>",
    ]);
  });

  it("keeps only an error code, never the mail server's message", async () => {
    const { mailer } = recorder(
      () => new Error("550 rejected: victim@example.com"),
    );
    enqueueMail(db, mail(1), now());
    await drainOutbox(db, mailer, now);
    expect(
      JSON.stringify(db.prepare("SELECT * FROM outbox").all()),
    ).not.toContain("victim@example.com");
    expect(row()).toMatchObject({ lastError: "SEND_FAILED" });
  });

  it("delivers a mail that failed earlier once the server recovers", async () => {
    let down = true;
    const { sent, mailer } = recorder(() =>
      down ? new Error("down") : undefined,
    );
    enqueueMail(db, mail(1), now());
    await drainOutbox(db, mailer, now);

    down = false;
    clock += 61_000;
    await drainOutbox(db, mailer, now);

    expect(sent).toHaveLength(1);
    expect(row()).toMatchObject({ status: "sent", attempts: 2 });
  });

  it("does not send a mail twice when two drains overlap", async () => {
    const sent: Mail[] = [];
    let nested: Promise<unknown> | undefined;
    const mailer: Mailer = {
      async send(m) {
        // A second drainer runs while this send is still in flight.
        nested ??= drainOutbox(db, mailer, now);
        await nested;
        sent.push(m);
      },
    };
    enqueueMail(db, mail(1), now());

    await drainOutbox(db, mailer, now);

    expect(sent).toHaveLength(1);
  });

  it("makes a mail due again if the sender died while holding the lease", async () => {
    const { sent, mailer } = recorder();
    enqueueMail(db, mail(1), now());
    // Simulate a crash after claiming: lease taken, nothing sent or recorded.
    db.prepare("UPDATE outbox SET next_attempt_at = ?").run(
      new Date(clock + 300_000).toISOString(),
    );

    expect((await drainOutbox(db, mailer, now)).sent).toBe(0);
    clock += 301_000;
    expect((await drainOutbox(db, mailer, now)).sent).toBe(1);
    expect(sent).toHaveLength(1);
  });

  it("deletes old sent and failed mail, which contain secret links, but keeps recent ones", async () => {
    const { mailer } = recorder();
    enqueueMail(db, mail(1), now());
    await drainOutbox(db, mailer, now);
    clock += 6 * 86_400_000;
    await drainOutbox(db, mailer, now);
    expect(db.prepare("SELECT COUNT(*) AS n FROM outbox").get()).toEqual({
      n: 1,
    });

    clock += 2 * 86_400_000;
    await drainOutbox(db, mailer, now);
    expect(db.prepare("SELECT COUNT(*) AS n FROM outbox").get()).toEqual({
      n: 0,
    });
  });
});
