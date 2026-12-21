// Child-process entry for the multi-process test: one sign-up against a shared DB file.
import { openDb } from "../../lib/db";
import { createSeatsService } from "../../lib/seats/service";

const [file, eventId, n] = process.argv.slice(2);
const svc = createSeatsService(openDb(file));
const result = svc.signUp(eventId, {
  name: `Worker ${n}`,
  email: `w${n}@example.com`,
});
process.stdout.write(JSON.stringify({ status: result.status }));
