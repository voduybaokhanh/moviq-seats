import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export type Db = Database.Database;

// Each entry runs once, in order; PRAGMA user_version records how many ran.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE events (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    starts_at  TEXT NOT NULL,
    capacity   INTEGER NOT NULL CHECK (capacity >= 1),
    created_at TEXT NOT NULL
  );

  -- registrations.id is monotonic, so it doubles as the FIFO order of the waitlist.
  CREATE TABLE registrations (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    email        TEXT NOT NULL,
    status       TEXT NOT NULL CHECK (status IN ('confirmed', 'waitlisted')),
    cancel_token TEXT NOT NULL UNIQUE,
    created_at   TEXT NOT NULL,
    UNIQUE (event_id, email)
  );

  CREATE INDEX idx_registrations_event_status ON registrations (event_id, status, id);
  `,
  `
  -- Secret that lets an organizer edit or delete their event. Existing rows get one
  -- generated here so every event stays manageable.
  ALTER TABLE events ADD COLUMN manage_token TEXT;
  UPDATE events SET manage_token = lower(hex(randomblob(24)));
  CREATE UNIQUE INDEX idx_events_manage_token ON events (manage_token);

  -- Fixed-window request counters (see lib/rate-limit.ts).
  CREATE TABLE rate_limits (
    key          TEXT NOT NULL,
    window_start INTEGER NOT NULL,
    count        INTEGER NOT NULL,
    PRIMARY KEY (key, window_start)
  );
  `,
  `
  -- Optional: lets the organizer get the manage link by email, now and when it is lost.
  ALTER TABLE events ADD COLUMN organizer_email TEXT;

  -- Mail waiting to be sent. Rows are written in the same transaction as the change that
  -- caused them (see lib/mail/outbox.ts), so a crash cannot lose an email.
  CREATE TABLE outbox (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    to_email        TEXT NOT NULL,
    subject         TEXT NOT NULL,
    body            TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    attempts        INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT NOT NULL,
    last_error      TEXT,
    created_at      TEXT NOT NULL,
    sent_at         TEXT
  );

  CREATE INDEX idx_outbox_due ON outbox (status, next_attempt_at);
  `,
  `
  -- Double opt-in: until the address owner presses Confirm, we send that address nothing
  -- but the confirmation mail. Registrations that already exist count as confirmed.
  ALTER TABLE registrations ADD COLUMN email_verified_at TEXT;
  UPDATE registrations SET email_verified_at = created_at;
  `,
];

// `target` lets tests build an older schema and then upgrade it.
export function migrate(db: Db, target: number = MIGRATIONS.length): void {
  const applied = db.pragma("user_version", { simple: true }) as number;
  for (let v = applied; v < target; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

export function openDb(file: string): Db {
  if (file !== ":memory:")
    fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("foreign_keys = ON");
  // Wait for a competing writer instead of failing immediately.
  db.pragma("busy_timeout = 5000");
  if (file !== ":memory:") db.pragma("journal_mode = WAL");
  migrate(db);
  return db;
}

// Survives Next.js dev hot reloads, which re-evaluate modules.
const globalForDb = globalThis as unknown as { seatsDb?: Db };

export function getDb(): Db {
  if (!globalForDb.seatsDb) {
    const file =
      process.env.SEATS_DB_PATH ?? path.join(process.cwd(), "data", "seats.db");
    globalForDb.seatsDb = openDb(file);
  }
  return globalForDb.seatsDb;
}
