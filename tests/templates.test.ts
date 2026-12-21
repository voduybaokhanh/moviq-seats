import { expect, it } from "vitest";
import { promotedMail } from "../lib/mail/templates";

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
