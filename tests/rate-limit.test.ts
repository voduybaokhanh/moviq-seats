import { beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../lib/db";
import { AppError } from "../lib/errors";
import { clientIp, createRateLimiter, type Rule } from "../lib/rate-limit";

const RULE: Rule = { name: "t", limit: 3, windowSeconds: 60 };
let db: Db;
let clock: number;
const limiter = () => createRateLimiter(db, () => new Date(clock));

beforeEach(() => {
  db = openDb(":memory:");
  clock = Date.parse("2027-01-01T00:00:10.000Z");
});

function expectLimited(fn: () => void): AppError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe("RATE_LIMITED");
    return e as AppError;
  }
  throw new Error("expected RATE_LIMITED, nothing thrown");
}

describe("rate limiter", () => {
  it("allows up to the limit, then blocks and says when to retry", () => {
    const l = limiter();
    for (let i = 0; i < 3; i++) l.hit(RULE, "ip1");

    const err = expectLimited(() => l.hit(RULE, "ip1"));
    expect(err.retryAfterSeconds).toBe(50); // window ends at :60, now is :10
  });

  it("counts each client and each rule separately", () => {
    const l = limiter();
    for (let i = 0; i < 3; i++) l.hit(RULE, "ip1");

    expect(() => l.hit(RULE, "ip2")).not.toThrow();
    expect(() => l.hit({ ...RULE, name: "other" }, "ip1")).not.toThrow();
  });

  it("starts fresh in the next window", () => {
    const l = limiter();
    for (let i = 0; i < 4; i++)
      try {
        l.hit(RULE, "ip1");
      } catch {
        /* over the limit on purpose */
      }

    clock += 60_000;

    expect(() => l.hit(RULE, "ip1")).not.toThrow();
  });

  it("keeps counting rejected requests, so hammering does not buy extra attempts", () => {
    const l = limiter();
    for (let i = 0; i < 10; i++)
      try {
        l.hit(RULE, "ip1");
      } catch {
        /* expected */
      }
    const rows = db.prepare("SELECT count FROM rate_limits").all() as {
      count: number;
    }[];
    expect(rows).toEqual([{ count: 10 }]);
  });

  it("deletes counters of old windows", () => {
    const l = limiter();
    l.hit(RULE, "ip1");
    clock += 2 * 86_400_000;
    l.hit(RULE, "ip2");

    const keys = (
      db.prepare("SELECT key FROM rate_limits").all() as { key: string }[]
    ).map((r) => r.key);
    expect(keys).toEqual(["t:ip2"]);
  });
});

describe("clientIp", () => {
  const req = (xff?: string) =>
    new Request("http://t", { headers: xff ? { "x-forwarded-for": xff } : {} });

  it("ignores the header unless a trusted proxy is configured, so a forged header changes nothing", () => {
    expect(clientIp(req("9.9.9.9"), {})).toBe("unknown");
    expect(clientIp(req("9.9.9.9"), { TRUSTED_PROXY_HOPS: "0" })).toBe(
      "unknown",
    );
  });

  it("takes the entry the nth trusted proxy appended, counting from the right", () => {
    const chain = "6.6.6.6, 1.2.3.4, 10.0.0.1"; // 6.6.6.6 was forged by the client
    expect(clientIp(req(chain), { TRUSTED_PROXY_HOPS: "1" })).toBe("10.0.0.1");
    expect(clientIp(req(chain), { TRUSTED_PROXY_HOPS: "2" })).toBe("1.2.3.4");
  });

  it("falls back to the shared bucket on a missing header, too few hops or a bad setting", () => {
    expect(clientIp(req(), { TRUSTED_PROXY_HOPS: "1" })).toBe("unknown");
    expect(clientIp(req("1.2.3.4"), { TRUSTED_PROXY_HOPS: "2" })).toBe(
      "unknown",
    );
    expect(clientIp(req("1.2.3.4"), { TRUSTED_PROXY_HOPS: "abc" })).toBe(
      "unknown",
    );
    expect(clientIp(req("1.2.3.4"), { TRUSTED_PROXY_HOPS: "-1" })).toBe(
      "unknown",
    );
  });
});
