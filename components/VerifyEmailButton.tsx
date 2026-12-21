"use client";

import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import type { MyRegistration } from "@/lib/seats/types";
import { useSubmit } from "./useSubmit";

// A button, not a link: opening a link (mail scanners and previews do) must not confirm anything.
export function VerifyEmailButton({ token }: { token: string }) {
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
        className="btn"
        disabled={pending}
        onClick={() =>
          run(async () => {
            await api<MyRegistration>(`/api/registrations/${token}/verify`, {
              method: "POST",
            });
            router.refresh();
          })
        }
      >
        {pending ? "Confirming…" : "Confirm my email"}
      </button>
    </div>
  );
}
