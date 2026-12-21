import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";
import { openDb } from "../lib/db";
import { createSeatsService } from "../lib/seats/service";

const run = promisify(execFile);
const WORKER = path.resolve(import.meta.dirname, "helpers/signup-worker.ts");

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "seats-concurrency-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

it("never over-books when many processes sign up for the last seats at once", async () => {
  const file = path.join(dir, "seats.db");
  const db = openDb(file);
  const svc = createSeatsService(db);
  const event = svc.createEvent({
    title: "Race",
    startsAt: new Date(Date.now() + 86_400_000).toISOString(),
    capacity: 3,
  });
  db.close();

  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      run(process.execPath, [
        "--import",
        "tsx",
        WORKER,
        file,
        event.id,
        String(i),
      ]),
    ),
  );

  const statuses = results.map(
    (r) => (JSON.parse(r.stdout) as { status: string }).status,
  );
  expect(statuses.filter((s) => s === "confirmed")).toHaveLength(3);
  expect(statuses.filter((s) => s === "waitlisted")).toHaveLength(7);

  const after = createSeatsService(openDb(file)).getEvent(event.id);
  expect(after.attendees).toHaveLength(3);
  expect(after.waitlist.map((w) => w.waitlistPosition)).toEqual([
    1, 2, 3, 4, 5, 6, 7,
  ]);
}, 60_000);
