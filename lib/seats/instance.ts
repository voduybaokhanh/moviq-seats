import { notFound } from "next/navigation";
import { getDb } from "../db";
import { AppError } from "../errors";
import { clientIp, createRateLimiter, type Rule } from "../rate-limit";
import { appUrl, getMailer, type Mail } from "../mail/mailer";
import { promotedMail, resendLinkMail } from "../mail/templates";
import { createSeatsService } from "./service";

// Fire-and-forget: the HTTP request must not wait for, or fail because of, the mail server.
// Only the error code is logged: error messages from mail servers can contain addresses.
function sendInBackground(mail: Mail): void {
  getMailer()
    .send(mail)
    .catch((e: { code?: string }) => {
      console.error("Mail send failed", { code: e?.code ?? "UNKNOWN" });
    });
}

// Single entry point for route handlers and server components.
export function seats() {
  return createSeatsService(getDb(), () => new Date(), {
    onPromoted: (p) => sendInBackground(promotedMail(p, appUrl())),
    onLinkRequested: (r) => sendInBackground(resendLinkMail(r, appUrl())),
  });
}

// For server-rendered pages: a missing event/registration becomes the 404 page.
export function orNotFound<T>(load: () => T): T {
  try {
    return load();
  } catch (e) {
    if (
      e instanceof AppError &&
      (e.code === "EVENT_NOT_FOUND" || e.code === "REGISTRATION_NOT_FOUND")
    ) {
      notFound();
    }
    throw e;
  }
}

// Counts one request from this client against `rule`; throws RATE_LIMITED when over the limit.
export function limitRequest(request: Request, rule: Rule, subject?: string): void {
  createRateLimiter(getDb()).hit(rule, subject ?? clientIp(request));
}
