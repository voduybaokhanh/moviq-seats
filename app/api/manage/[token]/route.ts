import { handle, ok, readJson } from "@/lib/http";
import { seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

export function GET(
  _request: Request,
  ctx: RouteContext<"/api/manage/[token]">,
) {
  return handle(async () =>
    ok(seats().getManagedEvent((await ctx.params).token)),
  );
}

export function DELETE(
  _request: Request,
  ctx: RouteContext<"/api/manage/[token]">,
) {
  return handle(async () => ok(seats().deleteEvent((await ctx.params).token)));
}

export function PATCH(
  request: Request,
  ctx: RouteContext<"/api/manage/[token]">,
) {
  return handle(async () => {
    const { token } = await ctx.params;
    return ok(seats().updateEvent(token, await readJson(request)));
  });
}
