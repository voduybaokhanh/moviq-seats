import { describe, expect, it, vi } from "vitest";

// getDb() reads this lazily on first use, so setting it before any handler runs is enough.
process.env.SEATS_DB_PATH = ":memory:";
// The tests give each request its own X-Forwarded-For; this says that header is trustworthy.
process.env.TRUSTED_PROXY_HOPS = "1";

import {
  GET as listEvents,
  POST as createEvent,
} from "../app/api/events/route";
import { GET as getEvent } from "../app/api/events/[id]/route";
import { POST as signUp } from "../app/api/events/[id]/registrations/route";
import { POST as resendLink } from "../app/api/events/[id]/resend-link/route";
import { POST as resendManageLink } from "../app/api/events/[id]/resend-manage-link/route";
import { DELETE as cancel } from "../app/api/registrations/[token]/route";
import * as verifyRoute from "../app/api/registrations/[token]/verify/route";
import {
  DELETE as deleteManaged,
  GET as getManaged,
  PATCH as patchManaged,
} from "../app/api/manage/[token]/route";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb } from "../lib/db";
import { RULES } from "../lib/rate-limit";
import { handle, ok } from "../lib/http";
import { createSeatsService } from "../lib/seats/service";

// Each request gets its own client IP unless a test pins one, so the rate limiter
// does not couple unrelated tests that share the in-memory database.
let nextIp = 0;
const json = (body: unknown, ip = `10.0.0.${++nextIp}`) =>
  new Request("http://test/api", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "x-forwarded-for": ip },
  });
const ctx = (params: Record<string, string>) =>
  ({ params: Promise.resolve(params) }) as never;
interface Payload {
  data?: { id: string } & Record<string, unknown>;
  error?: { code: string; message: string };
}
const body = async (res: Response) => (await res.json()) as Payload;

async function newEvent(capacity = 1) {
  const res = await createEvent(
    json({
      title: "API",
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      capacity,
    }),
  );
  return (await body(res)).data!.id;
}

describe("API contract", () => {
  it("wraps success in { data } with 201 on create", async () => {
    const res = await createEvent(
      json({
        title: "T",
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        capacity: 2,
      }),
    );
    expect(res.status).toBe(201);
    expect((await body(res)).data).toMatchObject({
      title: "T",
      capacity: 2,
      seatsLeft: 2,
    });
  });

  it("maps each failure to its status and the { error: { code, message } } shape", async () => {
    const id = await newEvent();
    const okSignUp = () =>
      signUp(json({ name: "A", email: "a@x.co" }), ctx({ id }));
    await okSignUp();

    const cases: [Response, number, string][] = [
      [await okSignUp(), 409, "ALREADY_REGISTERED"],
      [
        await signUp(json({ name: "", email: "bad" }), ctx({ id })),
        400,
        "VALIDATION",
      ],
      [
        await signUp(
          json({ name: "A", email: "a@x.co" }),
          ctx({ id: "missing" }),
        ),
        404,
        "EVENT_NOT_FOUND",
      ],
      [
        await getEvent(new Request("http://test"), ctx({ id: "missing" })),
        404,
        "EVENT_NOT_FOUND",
      ],
      [
        await cancel(new Request("http://test"), ctx({ token: "nope" })),
        404,
        "REGISTRATION_NOT_FOUND",
      ],
    ];
    for (const [res, status, code] of cases) {
      expect(res.status).toBe(status);
      const payload = await body(res);
      expect(payload.error?.code).toBe(code);
      expect(typeof payload.error?.message).toBe("string");
      expect(payload).not.toHaveProperty("data");
    }
  });

  it("answers a resend-link request identically for registered and unknown emails", async () => {
    const id = await newEvent();
    await signUp(json({ name: "A", email: "known@x.co" }), ctx({ id }));

    const known = await resendLink(json({ email: "known@x.co" }), ctx({ id }));
    const unknown = await resendLink(
      json({ email: "stranger@x.co" }),
      ctx({ id }),
    );

    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(await body(known)).toEqual(await body(unknown));
  });

  it("answers 429 with Retry-After after too many sign-ups from one IP, without affecting other IPs", async () => {
    const id = await newEvent(100);
    const fromSameIp = (n: number) =>
      signUp(
        json({ name: `P${n}`, email: `p${n}@x.co` }, "203.0.113.7"),
        ctx({ id }),
      );

    for (let n = 0; n < RULES.signUp.limit; n++)
      expect((await fromSameIp(n)).status).toBe(201);
    const blocked = await fromSameIp(99);

    expect(blocked.status).toBe(429);
    expect((await body(blocked)).error?.code).toBe("RATE_LIMITED");
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    const other = await signUp(
      json({ name: "Z", email: "z@x.co" }, "198.51.100.1"),
      ctx({ id }),
    );
    expect(other.status).toBe(201);
  });

  it("lets the organizer read emails and edit through the manage token, which is returned only at creation", async () => {
    const created = await createEvent(
      json({
        title: "Org",
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        capacity: 1,
      }),
    );
    const { id, manageToken } = (await body(created)).data as unknown as {
      id: string;
      manageToken: string;
    };
    await signUp(json({ name: "A", email: "attendee@x.co" }), ctx({ id }));

    const publicView = JSON.stringify(
      await body(await getEvent(new Request("http://test"), ctx({ id }))),
    );
    expect(publicView).not.toContain("attendee@x.co");
    expect(publicView).not.toContain(manageToken);

    const managed = await body(
      await getManaged(new Request("http://test"), ctx({ token: manageToken })),
    );
    expect(JSON.stringify(managed)).toContain("attendee@x.co");

    const patch = new Request("http://test", {
      method: "PATCH",
      body: JSON.stringify({ title: "Org v2" }),
    });
    const patched = await patchManaged(patch, ctx({ token: manageToken }));
    expect(patched.status).toBe(200);
    expect((await body(patched)).data).toMatchObject({
      title: "Org v2",
      promotedCount: 0,
    });

    const wrong = await getManaged(
      new Request("http://test"),
      ctx({ token: "wrong" }),
    );
    expect(wrong.status).toBe(404);

    const deleted = await deleteManaged(
      new Request("http://test", { method: "DELETE" }),
      ctx({ token: manageToken }),
    );
    expect(deleted.status).toBe(200);
    expect((await body(deleted)).data).toEqual({ removedRegistrations: 1 });
    expect(
      (await getEvent(new Request("http://test"), ctx({ id }))).status,
    ).toBe(404);
  });

  it("pages the event list from query-string parameters and rejects bad ones with 400", async () => {
    await newEvent();
    await newEvent();
    const page = await body(
      await listEvents(new Request("http://test/api/events?page=2&pageSize=1")),
    );
    expect(page.data).toMatchObject({ page: 2, pageSize: 1 });
    expect((page.data as unknown as { items: unknown[] }).items).toHaveLength(
      1,
    );

    const bad = await listEvents(
      new Request("http://test/api/events?pageSize=500"),
    );
    expect(bad.status).toBe(400);
    expect((await body(bad)).error?.code).toBe("VALIDATION");
  });

  it("answers a manage-link request identically whether or not the email is the organizer's", async () => {
    const created = await createEvent(
      json({
        title: "Org mail",
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        capacity: 1,
        organizerEmail: "boss@x.co",
      }),
    );
    const id = (await body(created)).data!.id;

    const right = await resendManageLink(
      json({ email: "boss@x.co" }),
      ctx({ id }),
    );
    const wrong = await resendManageLink(
      json({ email: "stranger@x.co" }),
      ctx({ id }),
    );

    expect(right.status).toBe(202);
    expect(wrong.status).toBe(202);
    expect(await body(right)).toEqual(await body(wrong));
  });

  it("confirms an email only through POST, so a mail scanner opening the link cannot confirm it", async () => {
    const id = await newEvent(5);
    const signedUp = await signUp(
      json({ name: "A", email: "verify@x.co" }),
      ctx({ id }),
    );
    const created = (await body(signedUp)).data!;
    const token = created.cancelToken as string;
    expect(created).toMatchObject({ emailVerified: false });

    expect("GET" in verifyRoute).toBe(false);
    const first = await verifyRoute.POST(
      new Request("http://test", { method: "POST" }),
      ctx({ token }),
    );
    const again = await verifyRoute.POST(
      new Request("http://test", { method: "POST" }),
      ctx({ token }),
    );
    expect((await body(first)).data).toMatchObject({ emailVerified: true });
    expect(again.status).toBe(200);

    const unknown = await verifyRoute.POST(
      new Request("http://test", { method: "POST" }),
      ctx({ token: "nope" }),
    );
    expect(unknown.status).toBe(404);
  });

  it("limits sign-ups per email address across IPs, so an inbox cannot be flooded with confirmation mails", async () => {
    const id = await newEvent(100);
    const attempt = (event: string) =>
      signUp(json({ name: "V", email: "victim@x.co" }), ctx({ id: event }));
    const events = [
      id,
      ...(await Promise.all(
        Array.from({ length: RULES.signUpPerEmail.limit }, () => newEvent(100)),
      )),
    ];

    const statuses: number[] = [];
    for (const event of events) statuses.push((await attempt(event)).status);

    expect(
      statuses.slice(0, RULES.signUpPerEmail.limit).every((s) => s === 201),
    ).toBe(true);
    expect(statuses[RULES.signUpPerEmail.limit]).toBe(429);
  });

  it("rejects a body that is not valid JSON with 400", async () => {
    const res = await createEvent(
      new Request("http://test/api", { method: "POST", body: "{oops" }),
    );
    expect(res.status).toBe(400);
    expect((await body(res)).error?.code).toBe("VALIDATION");
  });

  it("returns 503 (not 500) when another writer holds the database lock", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "seats-busy-"));
    const file = path.join(dir, "busy.db");
    const holder = openDb(file);
    const waiter = openDb(file);
    const event = createSeatsService(holder).createEvent({
      title: "Busy",
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      capacity: 1,
    });
    waiter.pragma("busy_timeout = 0");
    holder.exec("BEGIN IMMEDIATE"); // holds the write lock

    const res = await handle(() => {
      createSeatsService(waiter).signUp(event.id, {
        name: "A",
        email: "a@x.co",
      });
      return ok(null);
    });

    expect(res.status).toBe(503);
    const payload = await body(res);
    expect(payload.error?.code).toBe("BUSY");
    expect(JSON.stringify(payload)).not.toMatch(/SQLITE|locked/i);

    holder.exec("ROLLBACK");
    holder.close();
    waiter.close();
    fs.rmSync(dir, { recursive: true, force: true });
    log.mockRestore();
  });

  it("returns a generic 500 for unexpected errors and logs the detail server-side only", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await handle(() => {
      throw new Error("SQLITE_CORRUPT at /srv/secret/seats.db");
    });

    expect(res.status).toBe(500);
    const text = JSON.stringify(await body(res));
    expect(text).toContain("INTERNAL");
    expect(text).not.toMatch(/SQLITE|secret|seats\.db/);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
