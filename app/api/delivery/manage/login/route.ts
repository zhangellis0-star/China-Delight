import { canCreateTestOrders, getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import { SANDBOX_ADMIN_COOKIE, SANDBOX_SESSION_SECONDS, sandboxAdminConfigured, sandboxPasswordMatches, signSandboxAdmin } from "@/lib/delivery-sandbox-auth";
import { sandboxBody, sandboxJson, sandboxError } from "@/lib/delivery-sandbox-http";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Local-only login throttle. Global so hot reload does not reset failures.
const state = globalThis as typeof globalThis & { __deliveryLogin?: { count: number; until: number } };
export async function POST(request: Request) {
  if (!canCreateTestOrders(getDeliveryWorkflowMode())) return sandboxJson({ error: "Test management disabled." }, 404);
  if (!sandboxAdminConfigured()) return sandboxJson({ error: "Set DELIVERY_TEST_ADMIN_PASSWORD to at least 12 characters and restart." }, 503);
  try {
    const input = await sandboxBody(request, 4096);
    const now = Date.now();
    if (!state.__deliveryLogin || state.__deliveryLogin.until <= now) state.__deliveryLogin = { count: 0, until: now + 5 * 60_000 };
    if (state.__deliveryLogin.count >= 5) return sandboxJson({ error: "Too many attempts. Wait five minutes." }, 429);
    if (!sandboxPasswordMatches(input.password)) {
      state.__deliveryLogin.count++; return sandboxJson({ error: "Incorrect test admin password." }, 401);
    }
    state.__deliveryLogin.count = 0;
    const response = sandboxJson({ ok: true });
    response.cookies.set(SANDBOX_ADMIN_COOKIE, signSandboxAdmin(), { httpOnly: true, sameSite: "strict", path: "/", maxAge: SANDBOX_SESSION_SECONDS });
    return response;
  } catch (error) { return sandboxError(error); }
}
