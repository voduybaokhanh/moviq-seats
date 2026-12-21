"use client";

import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import type { CancelResult } from "@/lib/seats/types";
import { useSubmit } from "./useSubmit";

export function CancelButton({ token, eventId }: { token: string; eventId: string }) {
  const router = useRouter();
  const { pending, error, run } = useSubmit();

  return (
    <div className="stack">
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button
        className="btn btn-danger"
        disabled={pending}
        onClick={() =>
          run(async () => {
            await api<CancelResult>(`/api/registrations/${token}`, { method: "DELETE" });
            router.push(`/events/${eventId}`);
          })
        }
      >
        {pending ? "Cancelling…" : "Cancel my spot"}
      </button>
    </div>
  );
}
