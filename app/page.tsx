import Link from "next/link";
import { CreateEventForm } from "@/components/CreateEventForm";
import { LocalTime } from "@/components/LocalTime";
import { Pager } from "@/components/Pager";
import { seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: PageProps<"/">) {
  const raw = (await searchParams).page;
  // A missing or garbage ?page= falls back to the first page instead of erroring.
  const page = Math.max(
    1,
    Number.parseInt(Array.isArray(raw) ? raw[0] : (raw ?? ""), 10) || 1,
  );
  const { items: events, total, pageSize } = seats().listEvents({ page });

  return (
    <>
      <h1>Events</h1>
      {events.length === 0 ? (
        <p className="muted">
          {total === 0
            ? "No events yet. Create the first one below."
            : "No events on this page."}
        </p>
      ) : (
        <ul className="list">
          {events.map((event) => (
            <li key={event.id} className="row">
              <span>
                <Link href={`/events/${event.id}`}>{event.title}</Link>
                <br />
                <span className="muted">
                  <LocalTime iso={event.startsAt} />
                </span>
              </span>
              <span
                className={`badge ${event.seatsLeft > 0 ? "badge-ok" : "badge-warn"}`}
              >
                {event.seatsLeft > 0
                  ? `${event.seatsLeft} of ${event.capacity} seats left`
                  : `Full · ${event.waitlistCount} waiting`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} pageSize={pageSize} total={total} />

      <h2>Create an event</h2>
      <CreateEventForm />
    </>
  );
}
