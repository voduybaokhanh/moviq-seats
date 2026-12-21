import { handle, ok } from "@/lib/http";
import { seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export function GET(_request: Request, ctx: RouteContext<"/api/events/[id]">) {
  return handle(async () => ok(seats().getEvent((await ctx.params).id)));
}
