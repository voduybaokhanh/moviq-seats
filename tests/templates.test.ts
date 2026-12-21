import { expect, it } from "vitest";
import { promotedMail, resendLinkMail } from "../lib/mail/templates";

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
