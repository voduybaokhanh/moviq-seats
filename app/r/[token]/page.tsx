import Link from "next/link";
import { CancelButton } from "@/components/CancelButton";
import { VerifyEmailButton } from "@/components/VerifyEmailButton";
import { LocalTime } from "@/components/LocalTime";
import { orNotFound, seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

// Private page, reached only through the secret token returned at sign-up.
export default async function MySpotPage({ params }: PageProps<"/r/[token]">) {
  const { token } = await params;
  const reg = orNotFound(() => seats().getRegistration(token));

  return (
    <>
      <h1>{reg.eventTitle}</h1>
      <p className="muted">
        <LocalTime iso={reg.eventStartsAt} />
      </p>

      <div className="card stack">
        <p>
          Hi {reg.name},{" "}
          {reg.status === "confirmed" ? (
            <strong className="badge badge-ok">You&apos;re confirmed</strong>
          ) : (
            <strong className="badge badge-warn">
              Waitlist position {reg.waitlistPosition}
            </strong>
          )}
        </p>
        {reg.status === "waitlisted" && (
          <p className="muted">
            If a seat frees up you are promoted automatically. Reload this page
            to check.
          </p>
        )}
        {reg.emailVerified ? (
          <p className="muted">
            Your email is confirmed: you will hear from us if a seat opens up or
            the time changes.
          </p>
        ) : (
          <div className="stack">
            <p role="status">
              Your email is not confirmed yet, so we will not send you anything
              else about this event. Confirm it to get seat-opened and
              time-change emails.
            </p>
            <VerifyEmailButton token={token} />
          </div>
        )}
        <p className="muted">
          Bookmark this page: it is the only way to cancel your spot.
        </p>
        <CancelButton token={token} eventId={reg.eventId} />
      </div>

      <p>
        <Link href={`/events/${reg.eventId}`}>Back to the event</Link>
      </p>
    </>
  );
}
