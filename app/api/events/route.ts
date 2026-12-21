import { handle, ok, readJson } from "@/lib/http";
import { RULES } from "@/lib/rate-limit";
import { limitRequest, seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(() => ok(seats().listEvents()));
}

export function POST(request: Request) {
  return handle(async () => {
    limitRequest(request, RULES.createEvent);
    return ok(seats().createEvent(await readJson(request)), 201);
  });
}
