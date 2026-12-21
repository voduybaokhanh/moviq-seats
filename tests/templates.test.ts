import { expect, it } from "vitest";
import {
  confirmEmailMail,
  eventDeletedMail,
  organizerLinkMail,
  promotedMail,
  rescheduledMail,
  resendLinkMail,
} from "../lib/mail/templates";

it("promotion mail goes to the promoted person and links to their private spot page", () => {
  const mail = promotedMail(
    {
      name: "Linh",
      email: "linh@example.com",
      cancelToken: "tok123",
      eventId: "e1",
      eventTitle: "Design review",
      eventStartsAt: "2027-02-01T18:00:00.000Z",
    },
    "https://seats.example.com",
  );

  expect(mail.to).toBe("linh@example.com");
  expect(mail.subject).toBe("You're in: Design review");
  expect(mail.text).toContain("https://seats.example.com/r/tok123");
  expect(mail.text).toContain("6:00 PM UTC");
});

it("resend mail goes to the requester, states their status and links to their spot", () => {
  const mail = resendLinkMail(
    {
      name: "Linh",
      email: "linh@example.com",
      status: "waitlisted",
      cancelToken: "tok9",
      eventId: "e1",
      eventTitle: "Design review",
      eventStartsAt: "2027-02-01T18:00:00.000Z",
    },
    "https://seats.example.com",
  );

  expect(mail.to).toBe("linh@example.com");
  expect(mail.text).toContain("on the waitlist");
  expect(mail.text).toContain("https://seats.example.com/r/tok9");
});

it("reschedule mail shows old and new time in UTC and links to the attendee's own spot", () => {
  const mail = rescheduledMail(
    {
      name: "Linh",
      email: "linh@example.com",
      cancelToken: "tokR",
      eventId: "e1",
      eventTitle: "Design review",
      previousStartsAt: "2027-02-01T18:00:00.000Z",
      eventStartsAt: "2027-02-02T09:30:00.000Z",
    },
    "https://seats.example.com",
  );

  expect(mail.subject).toBe("New time: Design review");
  expect(mail.text).toContain("6:00 PM UTC");
  expect(mail.text).toContain("9:30 AM UTC");
  expect(mail.text).toContain("https://seats.example.com/r/tokR");
});

it("deleted-event mail names the event and carries no link", () => {
  const mail = eventDeletedMail({
    name: "Linh",
    email: "linh@example.com",
    eventTitle: "Design review",
    eventStartsAt: "2027-02-01T18:00:00.000Z",
  });

  expect(mail.to).toBe("linh@example.com");
  expect(mail.subject).toBe("Cancelled: Design review");
  expect(mail.text).not.toContain("http");
});

it("organizer mail carries both the public and the private manage link with a warning", () => {
  const mail = organizerLinkMail(
    {
      email: "boss@example.com",
      eventId: "e1",
      eventTitle: "Design review",
      eventStartsAt: "2027-02-01T18:00:00.000Z",
      manageToken: "mgr1",
    },
    "https://seats.example.com",
  );

  expect(mail.to).toBe("boss@example.com");
  expect(mail.text).toContain("https://seats.example.com/events/e1");
  expect(mail.text).toContain("https://seats.example.com/manage/mgr1");
  expect(mail.text).toMatch(/private/i);
});

it("confirmation mail says nothing else is sent until confirmed and links to the spot page", () => {
  const mail = confirmEmailMail(
    {
      name: "Linh",
      email: "linh@example.com",
      cancelToken: "tokC",
      eventId: "e1",
      eventTitle: "Design review",
      eventStartsAt: "2027-02-01T18:00:00.000Z",
    },
    "https://seats.example.com",
  );

  expect(mail.to).toBe("linh@example.com");
  expect(mail.subject).toBe("Confirm your email for Design review");
  expect(mail.text).toContain("https://seats.example.com/r/tokC");
  expect(mail.text).toMatch(/will not send you anything else/);
});
