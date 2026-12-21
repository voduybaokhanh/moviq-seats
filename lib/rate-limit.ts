import type { Db } from "./db";
import { AppError } from "./errors";

export interface Rule {
  name: string;
  limit: number;
  windowSeconds: number;
}

export const RULES = {
  signUp: { name: "sign-up", limit: 10, windowSeconds: 600 },
  createEvent: { name: "create-event", limit: 10, windowSeconds: 3600 },
  resendLink: { name: "resend-link", limit: 3, windowSeconds: 600 },
  // Stops one inbox being flooded from many IPs.
  resendLinkPerEmail: {
    name: "resend-link-email",
    limit: 3,
    windowSeconds: 3600,
  },
  // Stops one inbox being flooded with confirmation mails by sign-ups from many IPs.
  signUpPerEmail: { name: "sign-up-email", limit: 5, windowSeconds: 3600 },
  createEventPerEmail: {
    name: "create-event-email",
    limit: 3,
    windowSeconds: 3600,
  },
  resendManageLink: {
    name: "resend-manage-link",
    limit: 3,
    windowSeconds: 600,
  },
  resendManageLinkPerEmail: {
    name: "resend-manage-link-email",
    limit: 3,
    windowSeconds: 3600,
  },
} satisfies Record<string, Rule>;

// X-Forwarded-For is client-controlled until a proxy we operate appends to it. Each trusted
// proxy adds the address it saw on the right, so with TRUSTED_PROXY_HOPS=n the real client
// is the nth entry from the right; anything to its left may be forged and is ignored.
// With the default (0) the header is not trusted at all and every client shares one bucket:
// strict, but a forged header can never dodge a limit.
export function clientIp(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): string {
  const hops = Number.parseInt(env.TRUSTED_PROXY_HOPS ?? "0", 10);
  if (!Number.isInteger(hops) || hops < 1) return "unknown";
  const chain = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return chain[chain.length - hops] ?? "unknown";
}

// Fixed-window counter stored in SQLite, so every process sharing the DB shares the limit.
// Requests rejected for being over the limit still count; hammering does not reset the window.
export function createRateLimiter(db: Db, now: () => Date = () => new Date()) {
  return {
    hit(rule: Rule, subject: string): void {
      const nowSec = Math.floor(now().getTime() / 1000);
      const windowStart = nowSec - (nowSec % rule.windowSeconds);
      const key = `${rule.name}:${subject}`;

      const count = db
        .transaction((): number => {
          const row = db
            .prepare(
              `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
               ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1
               RETURNING count`,
            )
            .get(key, windowStart) as { count: number };
          if (row.count === 1) {
            // New window: drop this key's old windows, and anything a day stale for everyone.
            db.prepare(
              "DELETE FROM rate_limits WHERE key = ? AND window_start < ?",
            ).run(key, windowStart);
            db.prepare("DELETE FROM rate_limits WHERE window_start < ?").run(
              nowSec - 86_400,
            );
          }
          return row.count;
        })
        .immediate();

      if (count > rule.limit) {
        throw new AppError(
          "RATE_LIMITED",
          "Too many requests, please try again later",
          windowStart + rule.windowSeconds - nowSec,
        );
      }
    },
  };
}
