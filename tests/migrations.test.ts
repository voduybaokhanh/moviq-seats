import Database from "better-sqlite3";
import { expect, it } from "vitest";
import { migrate } from "../lib/db";

it("upgrading from schema v1 gives every existing event a unique manage token", () => {
  const db = new Database(":memory:");
  migrate(db, 1);
  const insert = db.prepare(
    "INSERT INTO events (id, title, starts_at, capacity, created_at) VALUES (?, 'Old', '2027-01-01T00:00:00.000Z', 1, '2026-01-01T00:00:00.000Z')",
  );
  insert.run("a");
  insert.run("b");

  migrate(db);

  const tokens = db.prepare("SELECT manage_token AS t FROM events").all() as {
    t: string;
  }[];
  expect(tokens).toHaveLength(2);
  expect(tokens.every((r) => r.t.length === 48)).toBe(true);
  expect(new Set(tokens.map((r) => r.t)).size).toBe(2);
  expect(db.pragma("user_version", { simple: true })).toBe(4);
});

it("running migrate twice changes nothing", () => {
  const db = new Database(":memory:");
  migrate(db);
  migrate(db);
  expect(db.pragma("user_version", { simple: true })).toBe(4);
});

it("upgrading from schema v2 keeps existing events and adds the outbox and organizer email", () => {
  const db = new Database(":memory:");
  migrate(db, 2);
  db.prepare(
    "INSERT INTO events (id, title, starts_at, capacity, created_at, manage_token) VALUES ('a', 'Old', '2027-01-01T00:00:00.000Z', 1, '2026-01-01T00:00:00.000Z', 'tok')",
  ).run();

  migrate(db);

  expect(
    db.prepare("SELECT title, organizer_email AS e FROM events").get(),
  ).toEqual({ title: "Old", e: null });
  db.prepare(
    "INSERT INTO outbox (to_email, subject, body, next_attempt_at, created_at) VALUES ('a@b.co', 's', 'b', 'n', 'c')",
  ).run();
  expect(db.prepare("SELECT status, attempts FROM outbox").get()).toEqual({
    status: "pending",
    attempts: 0,
  });
});

it("upgrading from schema v3 marks existing registrations as confirmed, so nobody loses their emails", () => {
  const db = new Database(":memory:");
  migrate(db, 3);
  db.prepare(
    "INSERT INTO events (id, title, starts_at, capacity, created_at, manage_token) VALUES ('a', 'Old', '2027-01-01T00:00:00.000Z', 1, '2026-01-01T00:00:00.000Z', 'tok')",
  ).run();
  db.prepare(
    "INSERT INTO registrations (event_id, name, email, status, cancel_token, created_at) VALUES ('a', 'N', 'n@x.co', 'confirmed', 'ct', '2026-02-02T00:00:00.000Z')",
  ).run();

  migrate(db);

  expect(
    db.prepare("SELECT email_verified_at AS v FROM registrations").get(),
  ).toEqual({ v: "2026-02-02T00:00:00.000Z" });
});
