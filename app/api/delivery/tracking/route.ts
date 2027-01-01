import { NextResponse } from "next/server";
import { getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import { getUberDirectTestConfig, UberQuoteError } from "@/lib/uber-direct";
import { readTestDeliveryTracking, validTestDeliveryId } from "@/lib/delivery-tracking";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET() {
  const config = getUberDirectTestConfig();
  if (!config || getDeliveryWorkflowMode() === "mock") return json({ error: "Delivery tracking is disabled." }, 404);
  // Only a specific, operator-configured test delivery can be read. No
  // arbitrary browser-supplied IDs and no customer/order PII are returned.
  const id = process.env.UBER_TEST_DELIVERY_ID?.trim();
  if (!validTestDeliveryId(id)) return json({ configured: false });
  try {
    return json({ configured: true, tracking: await readTestDeliveryTracking(config, id) });
  } catch (error) {
    if (error instanceof UberQuoteError) {
      if (error.kind === "unavailable") return json({ error: "No matching sandbox delivery found. Check the configured test delivery ID." }, 404);
      if (error.kind === "auth") return json({ error: "Uber test credentials could not be verified." }, 502);
      if (error.kind === "rate_limit") return json({ error: "Uber tracking limit reached. Try again later." }, 429);
    }
    return json({ error: "Could not retrieve the test delivery status. Try again later." }, 502);
  }
}
