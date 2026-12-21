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
    const body = await readJson(request);
    const email = (body as { email?: unknown } | null)?.email;
    if (typeof email === "string") {
      limitRequest(
        request,
        RULES.signUpPerEmail,
        email.trim().toLowerCase().slice(0, 254),
      );
    }
    return ok(seats().signUp(id, body), 201);
  });
}
