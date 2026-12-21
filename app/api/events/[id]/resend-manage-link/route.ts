import { handle, ok, readJson } from "@/lib/http";
import { RULES } from "@/lib/rate-limit";
import { limitRequest, seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

// 202 with the same body whether or not that email is the organizer's (no enumeration).
export function POST(
  request: Request,
  ctx: RouteContext<"/api/events/[id]/resend-manage-link">,
) {
  return handle(async () => {
    limitRequest(request, RULES.resendManageLink);
    const { id } = await ctx.params;
    const body = await readJson(request);
    const email = (body as { email?: unknown } | null)?.email;
    if (typeof email === "string") {
      limitRequest(
        request,
        RULES.resendManageLinkPerEmail,
        `${id}:${email.trim().toLowerCase().slice(0, 254)}`,
      );
    }
    seats().requestManageLink(id, body);
    return ok({ requested: true }, 202);
  });
}
