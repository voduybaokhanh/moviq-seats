import nodemailer, { type Transporter } from "nodemailer";

type Env = Record<string, string | undefined>;

export interface Mail {
  to: string;
  subject: string;
  text: string;
  /** Stable id for this exact mail; a retry reuses it, so receivers can spot a duplicate. */
  messageId?: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

// Dev default: nothing leaves the machine, the mail is printed instead.
export function consoleMailer(
  log: (line: string) => void = console.info,
): Mailer {
  return {
    async send(mail) {
      log(`[mail] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
    },
  };
}

// `transport` is injected so tests can pass a spy instead of opening an SMTP connection.
export function transportMailer(
  transport: Pick<Transporter, "sendMail">,
  from: string,
): Mailer {
  return {
    async send(mail) {
      await transport.sendMail({
        from,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        ...(mail.messageId ? { messageId: mail.messageId } : {}),
      });
    },
  };
}

// SMTP_URL (e.g. smtps://user:pass@smtp.example.com) switches on real sending.
// Credentials live only in the environment.
export function createMailerFromEnv(env: Env = process.env): Mailer {
  if (!env.SMTP_URL) return consoleMailer();
  return transportMailer(
    nodemailer.createTransport(env.SMTP_URL),
    env.MAIL_FROM ?? "Seats <no-reply@localhost>",
  );
}

// Survives Next.js dev hot reloads, like the DB handle.
const globalForMailer = globalThis as unknown as { seatsMailer?: Mailer };

export function getMailer(): Mailer {
  globalForMailer.seatsMailer ??= createMailerFromEnv();
  return globalForMailer.seatsMailer;
}

export function appUrl(env: Env = process.env): string {
  return (env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}
