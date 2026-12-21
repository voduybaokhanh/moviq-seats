"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import type { DeleteEventResult } from "@/lib/seats/types";
import { useSubmit } from "./useSubmit";

export function DeleteEventButton({
  token,
  signedUp,
}: {
  token: string;
  signedUp: number;
}) {
  const router = useRouter();
  const { pending, error, run } = useSubmit();
  // Deleting cannot be undone and drops everyone's spot, so it takes a second, explicit click.
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button className="btn btn-danger" onClick={() => setConfirming(true)}>
        Delete this event
      </button>
    );
  }

  return (
    <div className="stack">
      <p role="alert">
        Delete this event? You cannot undo this.{" "}
        {signedUp > 0
          ? `${signedUp} ${signedUp === 1 ? "person" : "people"} signed up will lose their spot and will not be notified.`
          : "Nobody has signed up yet."}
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
              await api<DeleteEventResult>(`/api/manage/${token}`, {
                method: "DELETE",
              });
              router.push("/");
            })
          }
        >
          {pending ? "Deleting…" : "Yes, delete it"}
        </button>
        <button
          className="btn btn-secondary"
          disabled={pending}
          onClick={() => setConfirming(false)}
        >
          Keep the event
        </button>
      </div>
    </div>
  );
}
