import { handle, ok, readJson } from "@/lib/http";
import { RULES } from "@/lib/rate-limit";
import { limitRequest, seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() =>
    ok(
      seats().listEvents(Object.fromEntries(new URL(request.url).searchParams)),
    ),
  );
}

export function POST(request: Request) {
  return handle(async () => {
    limitRequest(request, RULES.createEvent);
    const body = await readJson(request);
    const email = (body as { organizerEmail?: unknown } | null)?.organizerEmail;
    if (typeof email === "string") {
      limitRequest(
        request,
        RULES.createEventPerEmail,
        email.trim().toLowerCase().slice(0, 254),
      );
    }
    return ok(seats().createEvent(body), 201);
  });
}
