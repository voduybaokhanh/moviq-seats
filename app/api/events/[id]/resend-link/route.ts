import { handle, ok, readJson } from "@/lib/http";
import { RULES } from "@/lib/rate-limit";
import { limitRequest, seats } from "@/lib/seats/instance";

export const dynamic = "force-dynamic";

// 202 with the same body whether or not the email is registered (no account enumeration).
export function POST(
  request: Request,
  ctx: RouteContext<"/api/events/[id]/resend-link">,
) {
  return handle(async () => {
    limitRequest(request, RULES.resendLink);
    const { id } = await ctx.params;
    const body = await readJson(request);
    const email = (body as { email?: unknown } | null)?.email;
    if (typeof email === "string") {
      limitRequest(
        request,
        RULES.resendLinkPerEmail,
        `${id}:${email.trim().toLowerCase().slice(0, 254)}`,
      );
    }
    seats().requestLink(id, body);
    return ok({ requested: true }, 202);
  });
}
