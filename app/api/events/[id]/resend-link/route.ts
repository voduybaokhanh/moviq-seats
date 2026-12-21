import { handle, ok, readJson } from "@/lib/http";
import { seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

// 202 with the same body whether or not the email is registered (no account enumeration).
export function POST(request: Request, ctx: RouteContext<"/api/events/[id]/resend-link">) {
  return handle(async () => {
    const { id } = await ctx.params;
    seats().requestLink(id, await readJson(request));
    return ok({ requested: true }, 202);
  });
}
