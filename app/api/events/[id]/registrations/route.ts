import { handle, ok, readJson } from "@/lib/http";
import { RULES } from "@/lib/rate-limit";
import { limitRequest, seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export function POST(
  request: Request,
  ctx: RouteContext<"/api/events/[id]/registrations">,
) {
  return handle(async () => {
    limitRequest(request, RULES.signUp);
    const { id } = await ctx.params;
    return ok(seats().signUp(id, await readJson(request)), 201);
  });
}
