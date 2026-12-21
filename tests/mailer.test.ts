import { expect, it } from "vitest";
import {
  consoleMailer,
  createMailerFromEnv,
  transportMailer,
} from "../lib/mail/mailer";

const mail = { to: "a@example.com", subject: "Hi", text: "Body line" };

it("console mailer prints recipient, subject and body instead of sending", async () => {
  const lines: string[] = [];
  await consoleMailer((l) => lines.push(l)).send(mail);
  expect(lines.join("\n")).toContain("to=a@example.com");
  expect(lines.join("\n")).toContain("Body line");
});

it("transport mailer hands recipient, sender, subject and body to the transport", async () => {
  const sent: unknown[] = [];
  const transport = {
    sendMail: async (m: unknown) => void sent.push(m),
  } as unknown as Parameters<typeof transportMailer>[0];

  await transportMailer(transport, "Seats <no-reply@example.com>").send(mail);

  expect(sent).toEqual([
    {
      from: "Seats <no-reply@example.com>",
      to: "a@example.com",
      subject: "Hi",
      text: "Body line",
    },
  ]);
});

it("falls back to the console mailer when SMTP_URL is not set", async () => {
  const lines: string[] = [];
  const original = console.info;
  console.info = (l: string) => void lines.push(l);
  try {
    await createMailerFromEnv({}).send(mail);
  } finally {
    console.info = original;
  }
  expect(lines[0]).toContain("[mail]");
});
