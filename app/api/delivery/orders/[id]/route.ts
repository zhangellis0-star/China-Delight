import { canCreateTestOrders, getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import { getSandboxCustomerOrder } from "@/lib/delivery-sandbox-orders";
import { sandboxJson, sandboxError } from "@/lib/delivery-sandbox-http";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(request: Request, context: { params: { id: string } }) {
  if (!canCreateTestOrders(getDeliveryWorkflowMode())) return sandboxJson({ error: "Test orders disabled." }, 404);
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  try { return sandboxJson({ order: await getSandboxCustomerOrder(context.params.id, token) }); }
  catch (error) { return sandboxError(error); }
}
