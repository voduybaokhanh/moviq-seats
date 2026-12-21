"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import type { CancelResult } from "@/lib/seats/types";
import { useSubmit } from "./useSubmit";

export function CancelButton({
  token,
  eventId,
}: {
  token: string;
  eventId: string;
}) {
  const router = useRouter();
  const { pending, error, run } = useSubmit();
  // Cancelling frees the seat for someone else, so it takes a second, explicit click.
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button className="btn btn-danger" onClick={() => setConfirming(true)}>
        Cancel my spot
      </button>
    );
  }

  return (
    <div className="stack">
      <p role="alert">
        Cancel your spot? You cannot undo this. Signing up again puts you at the
        back of the line.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="actions">
        <button
          className="btn btn-danger"
          disabled={pending}
          onClick={() =>
            run(async () => {
              await api<CancelResult>(`/api/registrations/${token}`, {
                method: "DELETE",
              });
              router.push(`/events/${eventId}`);
            })
          }
        >
          {pending ? "Cancelling…" : "Yes, cancel my spot"}
        </button>
        <button
          className="btn btn-secondary"
          disabled={pending}
          onClick={() => setConfirming(false)}
        >
          Keep my spot
        </button>
      </div>
    </div>
  );
}
