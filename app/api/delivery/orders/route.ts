import { canCreateTestOrders, getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import { createSandboxOrder } from "@/lib/delivery-sandbox-orders";
import { sandboxBody, sandboxError, sandboxJson } from "@/lib/delivery-sandbox-http";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!canCreateTestOrders(getDeliveryWorkflowMode())) return sandboxJson({ error: "Test orders disabled." }, 404);
  try { return sandboxJson({ order: await createSandboxOrder(await sandboxBody(request)) }, 201); }
  catch (error) { return sandboxError(error); }
}
