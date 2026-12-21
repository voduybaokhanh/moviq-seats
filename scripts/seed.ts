import { getDb } from "../lib/db";
import { createSeatsService } from "../lib/seats/service";

// Idempotent: does nothing when the database already has events.
const db = getDb();
const svc = createSeatsService(db);

if (svc.listEvents().length > 0) {
  console.log("Database already has events, skipping seed.");
  process.exit(0);
}

const inDays = (d: number) =>
  new Date(Date.now() + d * 86_400_000).toISOString();
const people = ["Linh", "Minh", "An", "Bao", "Chi", "Dung"];

function fill(eventId: string, count: number) {
  for (const name of people.slice(0, count)) {
    svc.signUp(eventId, { name, email: `${name.toLowerCase()}@example.com` });
  }
}

const roomy = svc.createEvent({
  title: "Intro to TypeScript workshop",
  startsAt: inDays(7),
  capacity: 5,
});
fill(roomy.id, 2);

const full = svc.createEvent({
  title: "Sold-out design review",
  startsAt: inDays(3),
  capacity: 2,
});
fill(full.id, 5); // 2 confirmed, 3 on the waitlist

svc.createEvent({
  title: "Open mic night (empty)",
  startsAt: inDays(14),
  capacity: 20,
});

console.log("Seeded 3 demo events.");
