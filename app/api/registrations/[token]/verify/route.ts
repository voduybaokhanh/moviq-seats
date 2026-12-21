import { handle, ok } from "@/lib/http";
import { seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

// POST on purpose: mail scanners and link previews open links with GET, and must not
// be able to "confirm" an address by doing so.
export function POST(
  _request: Request,
  ctx: RouteContext<"/api/registrations/[token]/verify">,
) {
  return handle(async () => ok(seats().verifyEmail((await ctx.params).token)));
}
