import { notFound } from "next/navigation";
import { getDb } from "../db";
import { AppError } from "../errors";
import { clientIp, createRateLimiter, type Rule } from "../rate-limit";
import { appUrl, getMailer, type Mail } from "../mail/mailer";
import { drainSoon, enqueueMail } from "../mail/outbox";
import {
  confirmEmailMail,
  eventDeletedMail,
  organizerLinkMail,
  promotedMail,
  rescheduledMail,
  resendLinkMail,
} from "../mail/templates";
import { createSeatsService } from "./service";

// Single entry point for route handlers and server components.
// Mail is written to the outbox inside the transaction that causes it (see SeatsHooks);
// a drain is scheduled for after the request, once that transaction has committed.
export function seats() {
  const db = getDb();
  const queue = (mail: Mail) => {
    enqueueMail(db, mail);
    setImmediate(() => void drainSoon(db, getMailer()));
  };
  return createSeatsService(db, () => new Date(), {
    onPromoted: (p) => queue(promotedMail(p, appUrl())),
    onVerifyEmail: (c) => queue(confirmEmailMail(c, appUrl())),
    onLinkRequested: (r) => queue(resendLinkMail(r, appUrl())),
    onOrganizerLink: (o) => queue(organizerLinkMail(o, appUrl())),
    onRescheduled: (n) => queue(rescheduledMail(n, appUrl())),
    onEventDeleted: (n) => queue(eventDeletedMail(n)),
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
export function limitRequest(
  request: Request,
  rule: Rule,
  subject?: string,
): void {
  createRateLimiter(getDb()).hit(rule, subject ?? clientIp(request));
}
