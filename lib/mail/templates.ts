import type {
  AttendeeContact,
  DeletedNotice,
  LinkRequest,
  OrganizerLink,
  PromotedAttendee,
  RescheduledNotice,
} from "../seats/types";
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

export function rescheduledMail(n: RescheduledNotice, baseUrl: string): Mail {
  return {
    to: n.email,
    subject: `New time: ${n.eventTitle}`,
    text: [
      `Hi ${n.name},`,
      "",
      `"${n.eventTitle}" has moved.`,
      `Was: ${whenUtc(n.previousStartsAt)}`,
      `Now: ${whenUtc(n.eventStartsAt)}`,
      "",
      "Your place is unchanged. If the new time does not work for you, you can cancel here:",
      `${baseUrl}/r/${n.cancelToken}`,
    ].join("\n"),
  };
}

export function eventDeletedMail(n: DeletedNotice): Mail {
  return {
    to: n.email,
    subject: `Cancelled: ${n.eventTitle}`,
    text: [
      `Hi ${n.name},`,
      "",
      `The organizer cancelled "${n.eventTitle}" (${whenUtc(n.eventStartsAt)}).`,
      "Your spot no longer exists and there is nothing more for you to do.",
    ].join("\n"),
  };
}

export function organizerLinkMail(o: OrganizerLink, baseUrl: string): Mail {
  return {
    to: o.email,
    subject: `Manage your event: ${o.eventTitle}`,
    text: [
      `Your event "${o.eventTitle}" (${whenUtc(o.eventStartsAt)}) is set up.`,
      "",
      `Share with attendees: ${baseUrl}/events/${o.eventId}`,
      `Manage it (edit, see sign-ups, delete): ${baseUrl}/manage/${o.manageToken}`,
      "",
      "Keep the manage link private: anyone who has it can change or delete the event.",
    ].join("\n"),
  };
}

export function confirmEmailMail(c: AttendeeContact, baseUrl: string): Mail {
  return {
    to: c.email,
    subject: `Confirm your email for ${c.eventTitle}`,
    text: [
      `Hi ${c.name},`,
      "",
      `This address was used to sign up for "${c.eventTitle}" (${whenUtc(c.eventStartsAt)}).`,
      "Until you confirm it, we will not send you anything else about the event",
      "(no seat-opened or time-change emails). To confirm, open your spot and press Confirm:",
      `${baseUrl}/r/${c.cancelToken}`,
      "",
      "If this was not you, ignore this email or cancel the spot on that page.",
    ].join("\n"),
  };
}
