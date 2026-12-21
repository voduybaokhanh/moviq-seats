import type { PromotedAttendee } from "../seats/types";
import type { Mail } from "./mailer";

// Mail has no viewer time zone to adapt to, so the time is always shown in UTC.
function whenUtc(iso: string): string {
  return `${new Date(iso).toLocaleString("en-US", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "UTC",
  })} UTC`;
}

export function promotedMail(p: PromotedAttendee, baseUrl: string): Mail {
  return {
    to: p.email,
    subject: `You're in: ${p.eventTitle}`,
    text: [
      `Hi ${p.name},`,
      "",
      `A seat opened up and you moved from the waitlist to confirmed for "${p.eventTitle}".`,
      `When: ${whenUtc(p.eventStartsAt)}`,
      "",
      `Your spot (and the only way to cancel it): ${baseUrl}/r/${p.cancelToken}`,
    ].join("\n"),
  };
}
