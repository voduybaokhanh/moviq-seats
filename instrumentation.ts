// Runs once when the Next.js server starts. Mail that failed to send is retried from here,
// so a mail server outage heals without waiting for the next request.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getDb } = await import("./lib/db");
  const { getMailer } = await import("./lib/mail/mailer");
  const { drainSoon } = await import("./lib/mail/outbox");
  setInterval(() => void drainSoon(getDb(), getMailer()), 30_000).unref();
}
