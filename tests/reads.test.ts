import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openDb, type Db } from "../lib/db";
import { createSeatsService } from "../lib/seats/service";

let dir: string;
let writerDb: Db;
let readerDb: Db;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "seats-reads-"));
  const file = path.join(dir, "reads.db");
  writerDb = openDb(file);
  readerDb = openDb(file);
});

afterEach(() => {
  writerDb.close();
  readerDb.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const startsAt = () => new Date(Date.now() + 86_400_000).toISOString();

it("server-rendered reads are not blocked while another connection holds the write lock", () => {
  const event = createSeatsService(writerDb).createEvent({
    title: "Reads",
    startsAt: startsAt(),
    capacity: 2,
  });
  readerDb.pragma("busy_timeout = 0"); // fail at once instead of waiting
  writerDb.exec("BEGIN IMMEDIATE");

  const reader = createSeatsService(readerDb);
  expect(reader.listEvents().items).toHaveLength(1);
  expect(reader.getEvent(event.id).title).toBe("Reads");

  writerDb.exec("ROLLBACK");
});

it("getEvent returns counts and lists from one snapshot even if a sign-up lands between its queries", () => {
  const writer = createSeatsService(writerDb);
  const event = writer.createEvent({
    title: "Snapshot",
    startsAt: startsAt(),
    capacity: 5,
  });
  writer.signUp(event.id, { name: "First", email: "first@example.com" });

  // Right before getEvent reads the attendee list, another connection signs someone up.
  let injected = false;
  const racing = new Proxy(readerDb, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (prop !== "prepare")
        return typeof value === "function" ? value.bind(target) : value;
      return (sql: string) => {
        if (
          !injected &&
          sql.includes("SELECT id, name, status FROM registrations")
        ) {
          injected = true;
          writer.signUp(event.id, { name: "Late", email: "late@example.com" });
        }
        return target.prepare(sql);
      };
    },
  });

  const detail = createSeatsService(racing).getEvent(event.id);

  expect(injected).toBe(true);
  expect(detail.confirmedCount).toBe(1);
  expect(detail.attendees).toHaveLength(detail.confirmedCount);
  expect(detail.waitlist).toHaveLength(detail.waitlistCount);
  // The new sign-up is visible to the next read.
  expect(
    createSeatsService(readerDb).getEvent(event.id).attendees,
  ).toHaveLength(2);
});
