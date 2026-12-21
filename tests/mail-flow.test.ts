import { afterAll, beforeAll, expect, it, vi } from "vitest";

// getDb() reads this lazily on first use.
process.env.SEATS_DB_PATH = ":memory:";

import { getDb } from "../lib/db";
import { seats } from "../lib/seats/instance";

const STARTS = new Date(Date.now() + 86_400_000).toISOString();
const queued = () =>
  getDb().prepare("SELECT to_email AS to_, subject, body FROM outbox ORDER BY id").all() as {
    to_: string;
    subject: string;
    body: string;
  }[];

// The background drain prints through the console mailer; keep the test output clean.
beforeAll(() => void vi.spyOn(console, "info").mockImplementation(() => {}));
afterAll(() => vi.restoreAllMocks());

it("a cancel queues the promotion mail, with the promoted person's private link, in the same step", () => {
  const svc = seats();
  const ev = svc.createEvent({ title: "Flow", startsAt: STARTS, capacity: 1 });
  const a = svc.signUp(ev.id, { name: "A", email: "a@example.com" });
  const b = svc.signUp(ev.id, { name: "B", email: "b@example.com" });
  getDb().prepare("DELETE FROM outbox").run();

  svc.cancel(a.cancelToken);

  const mail = queued();
  expect(mail).toHaveLength(1);
  expect(mail[0].to_).toBe("b@example.com");
  expect(mail[0].subject).toBe("You're in: Flow");
  expect(mail[0].body).toContain(`/r/${b.cancelToken}`);
});

it("a link request queues mail only for a registered email", () => {
  const svc = seats();
  const ev = svc.createEvent({ title: "Flow2", startsAt: STARTS, capacity: 1 });
  svc.signUp(ev.id, { name: "C", email: "c@example.com" });
  getDb().prepare("DELETE FROM outbox").run();

  svc.requestLink(ev.id, { email: "nobody@example.com" });
  expect(queued()).toHaveLength(0);

  svc.requestLink(ev.id, { email: "c@example.com" });
  expect(queued().map((m) => m.to_)).toEqual(["c@example.com"]);
});

it("creating an event with an organizer email queues the manage link; asking again queues it again", () => {
  const svc = seats();
  getDb().prepare("DELETE FROM outbox").run();

  const ev = svc.createEvent({ title: "Flow3", startsAt: STARTS, capacity: 1, organizerEmail: "boss@example.com" });
  svc.requestManageLink(ev.id, { email: "boss@example.com" });

  const mail = queued();
  expect(mail.map((m) => m.to_)).toEqual(["boss@example.com", "boss@example.com"]);
  expect(mail.every((m) => m.body.includes(`/manage/${ev.manageToken}`))).toBe(true);
});
