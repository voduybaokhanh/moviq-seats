import { handle, ok, readJson } from "@/lib/http";
import { seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(() => ok(seats().listEvents()));
}

export function POST(request: Request) {
  return handle(async () =>
    ok(seats().createEvent(await readJson(request)), 201),
  );
}
