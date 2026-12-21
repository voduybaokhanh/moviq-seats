import { handle, ok } from "@/lib/http";
import { seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export function GET(
  _request: Request,
  ctx: RouteContext<"/api/registrations/[token]">,
) {
  return handle(async () =>
    ok(seats().getRegistration((await ctx.params).token)),
  );
}

export function DELETE(
  _request: Request,
  ctx: RouteContext<"/api/registrations/[token]">,
) {
  return handle(async () => ok(seats().cancel((await ctx.params).token)));
}
