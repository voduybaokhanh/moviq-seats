import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1>Not found</h1>
      <p className="muted">
        That event or registration does not exist, or the spot was already
        cancelled.
      </p>
      <p>
        <Link href="/">Back to events</Link>
      </p>
    </>
  );
}
