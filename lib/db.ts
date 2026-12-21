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
];

export function migrate(db: Db): void {
  const applied = db.pragma("user_version", { simple: true }) as number;
  for (let v = applied; v < MIGRATIONS.length; v++) {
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
