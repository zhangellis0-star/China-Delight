import { cookies } from "next/headers";
import { canCreateTestOrders, canRequestUberSandbox, getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import { isSandboxAdmin, SANDBOX_ADMIN_COOKIE } from "@/lib/delivery-sandbox-auth";
import { actOnSandboxOrder, listSandboxOrders } from "@/lib/delivery-sandbox-orders";
import { sandboxBody, sandboxError, sandboxJson } from "@/lib/delivery-sandbox-http";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
function gate() {
  if (!canCreateTestOrders(getDeliveryWorkflowMode())) return sandboxJson({ error: "Test management disabled." }, 404);
  if (!isSandboxAdmin(cookies().get(SANDBOX_ADMIN_COOKIE)?.value)) return sandboxJson({ error: "Sign in to manage test deliveries." }, 401);
}
export async function GET() {
  const denied = gate(); if (denied) return denied;
  try { return sandboxJson({ orders: await listSandboxOrders(), mode: getDeliveryWorkflowMode(), uberDispatchEnabled: canRequestUberSandbox() }); }
  catch (error) { return sandboxError(error); }
}
export async function POST(request: Request) {
  const denied = gate(); if (denied) return denied;
  try {
    const input = await sandboxBody(request, 4096);
    if (typeof input.id !== "string") return sandboxJson({ error: "Order required." }, 400);
    return sandboxJson({ order: await actOnSandboxOrder(input.id, input.action, input.prepMinutes) });
  } catch (error) { return sandboxError(error); }
}
