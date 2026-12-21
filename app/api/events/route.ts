import { handle, ok, readJson } from "@/lib/http";
import { RULES } from "@/lib/rate-limit";
import { limitRequest, seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() =>
    ok(seats().listEvents(Object.fromEntries(new URL(request.url).searchParams))),
  );
}

export function POST(request: Request) {
  return handle(async () => {
    limitRequest(request, RULES.createEvent);
    return ok(seats().createEvent(await readJson(request)), 201);
  });
}
