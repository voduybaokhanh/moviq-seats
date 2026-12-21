import { handle, ok, readJson } from "@/lib/http";
import { seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export function POST(
  request: Request,
  ctx: RouteContext<"/api/events/[id]/registrations">,
) {
  return handle(async () => {
    const { id } = await ctx.params;
    return ok(seats().signUp(id, await readJson(request)), 201);
  });
}
