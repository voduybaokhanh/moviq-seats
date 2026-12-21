import Link from "next/link";
import { CreateEventForm } from "@/components/CreateEventForm";
import { LocalTime } from "@/components/LocalTime";
import { seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export default function Home() {
  const events = seats().listEvents();

  return (
    <>
      <h1>Events</h1>
      {events.length === 0 ? (
        <p className="muted">No events yet. Create the first one below.</p>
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

      <h2>Create an event</h2>
      <CreateEventForm />
    </>
  );
}
