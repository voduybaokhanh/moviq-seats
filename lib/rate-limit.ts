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
  resendLinkPerEmail: { name: "resend-link-email", limit: 3, windowSeconds: 3600 },
  resendManageLink: { name: "resend-manage-link", limit: 3, windowSeconds: 600 },
  resendManageLinkPerEmail: { name: "resend-manage-link-email", limit: 3, windowSeconds: 3600 },
} satisfies Record<string, Rule>;

// First hop of X-Forwarded-For. Only trustworthy behind a reverse proxy that sets or
// overwrites the header: a client talking to the app directly can forge it.
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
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
            db.prepare("DELETE FROM rate_limits WHERE key = ? AND window_start < ?").run(key, windowStart);
            db.prepare("DELETE FROM rate_limits WHERE window_start < ?").run(nowSec - 86_400);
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
