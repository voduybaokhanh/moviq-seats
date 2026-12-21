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

  const tokens = db.prepare("SELECT manage_token AS t FROM events").all() as { t: string }[];
  expect(tokens).toHaveLength(2);
  expect(tokens.every((r) => r.t.length === 48)).toBe(true);
  expect(new Set(tokens.map((r) => r.t)).size).toBe(2);
  expect(db.pragma("user_version", { simple: true })).toBe(2);
});

it("running migrate twice changes nothing", () => {
  const db = new Database(":memory:");
  migrate(db);
  migrate(db);
  expect(db.pragma("user_version", { simple: true })).toBe(2);
});
