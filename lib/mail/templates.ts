import type { LinkRequest, PromotedAttendee } from "../seats/types";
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

export function resendLinkMail(r: LinkRequest, baseUrl: string): Mail {
  const state = r.status === "confirmed" ? "confirmed" : "on the waitlist";
  return {
    to: r.email,
    subject: `Your link for ${r.eventTitle}`,
    text: [
      `Hi ${r.name},`,
      "",
      `You asked for your link to "${r.eventTitle}" (${whenUtc(r.eventStartsAt)}). You are ${state}.`,
      "",
      `Your spot (and the only way to cancel it): ${baseUrl}/r/${r.cancelToken}`,
      "",
      "If you did not ask for this, you can ignore this email.",
    ].join("\n"),
  };
}
