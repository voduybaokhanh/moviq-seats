"use client";

import { useEffect } from "react";

// Fallback for unexpected failures in server-rendered pages (e.g. the DB is unreachable).
export default function Error({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="stack">
      <h1>Something went wrong</h1>
      <p className="muted">
        We could not load this page. Your data is safe, please try again.
      </p>
      <button className="btn" onClick={() => retry()}>
        Try again
      </button>
    </div>
  );
}
