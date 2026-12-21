import type { AddressInfo } from "node:net";
import { SMTPServer } from "smtp-server";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openDb, type Db } from "../lib/db";
import { createMailerFromEnv } from "../lib/mail/mailer";
import { drainOutbox, enqueueMail } from "../lib/mail/outbox";

// A real SMTP server on localhost: these tests speak the actual protocol through
// nodemailer, which a spy transport cannot. Nothing leaves the machine.
const servers: SMTPServer[] = [];
let db: Db;
let clock: number;
const now = () => new Date(clock);

function startServer(port = 0): Promise<{ port: number; received: string[] }> {
  const received: string[] = [];
  const server = new SMTPServer({
    authOptional: true,
    disabledCommands: ["STARTTLS", "AUTH"],
    onData(stream, _session, done) {
      const chunks: Buffer[] = [];
      stream.on("data", (c: Buffer) => chunks.push(c));
      stream.on("end", () => {
        received.push(Buffer.concat(chunks).toString("utf8"));
        done();
      });
    },
  });
  servers.push(server);
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () =>
      resolve({
        port: (server.server.address() as AddressInfo).port,
        received,
      }),
    );
  });
}

const stop = (server: SMTPServer) =>
  new Promise<void>((resolve) => server.close(() => resolve()));
const mailerFor = (port: number) =>
  createMailerFromEnv({
    SMTP_URL: `smtp://127.0.0.1:${port}/?ignoreTLS=true`,
    MAIL_FROM: "Seats <seats@example.test>",
  });

beforeEach(() => {
  db = openDb(":memory:");
  clock = Date.parse("2027-01-01T00:00:00.000Z");
});
afterEach(async () => {
  await Promise.all(servers.splice(0).map(stop));
});

it("delivers a queued mail over real SMTP with sender, recipient, subject, body and a stable Message-ID", async () => {
  const { port, received } = await startServer();
  enqueueMail(
    db,
    {
      to: "guest@example.com",
      subject: "Hello there",
      text: "Plain body line",
    },
    now(),
  );

  const result = await drainOutbox(db, mailerFor(port), now);

  expect(result).toEqual({ sent: 1, retrying: 0, failed: 0 });
  expect(received).toHaveLength(1);
  expect(received[0]).toMatch(/^From: Seats <seats@example\.test>/m);
  expect(received[0]).toMatch(/^To: guest@example\.com/m);
  expect(received[0]).toMatch(/^Subject: Hello there/m);
  expect(received[0]).toMatch(/^Message-ID: <outbox-1@seats\.local>/m);
  expect(received[0]).toContain("Plain body line");
});

it("keeps the mail while the SMTP server is down and delivers it once, with the same Message-ID, after it comes back", async () => {
  // Reserve a port, then stop the server so the first attempt hits a closed port.
  const first = await startServer();
  await stop(servers.pop()!);
  enqueueMail(
    db,
    { to: "guest@example.com", subject: "Retry me", text: "Body" },
    now(),
  );
  const mailer = mailerFor(first.port);

  expect(await drainOutbox(db, mailer, now)).toEqual({
    sent: 0,
    retrying: 1,
    failed: 0,
  });

  const second = await startServer(first.port);
  clock += 61_000;
  expect(await drainOutbox(db, mailer, now)).toEqual({
    sent: 1,
    retrying: 0,
    failed: 0,
  });

  expect(second.received).toHaveLength(1);
  expect(second.received[0]).toMatch(/^Message-ID: <outbox-1@seats\.local>/m);
  expect(second.received[0]).toMatch(/^Subject: Retry me/m);
});
