import { canRequestUberSandbox } from "@/lib/delivery-workflow-mode";
import { requestDrivingDistance } from "@/lib/delivery-quote";
import { customerDeliveryFeeCents } from "@/lib/delivery-pricing";
import { DELIVERY_PICKUP_ADDRESS, formatUberAddress, getUberAccessToken, getUberDirectTestConfig, requestUberQuoteDetails } from "@/lib/uber-direct";
import { safeUberTrackingUrl, validTestDeliveryId } from "@/lib/delivery-tracking";
import type { SandboxDeliveryOrder } from "@/lib/delivery-sandbox-types";
import type { DeliveryTracking } from "@/lib/delivery-tracking-display";
import type { UberPickupWindow } from "@/lib/uber-direct";
import { deliveryStatusLabels } from "@/lib/delivery-tracking-display";

export class SandboxDispatchError extends Error {
  constructor(message: string, public readonly ambiguous: boolean) { super(message); }
}
export function pickupWindow(readyAt: string, now = Date.now()): UberPickupWindow {
  const ready = Math.max(now + 60_000, Date.parse(readyAt));
  return { pickup_ready_dt: new Date(ready).toISOString(), pickup_deadline_dt: new Date(Math.max(ready + 15 * 60_000, now + 20 * 60_000)).toISOString() };
}
export function buildSandboxDispatchPayload(order: SandboxDeliveryOrder, quoteId: string, window: UberPickupWindow) {
  return {
    quote_id: quoteId,
    pickup_address: formatUberAddress(DELIVERY_PICKUP_ADDRESS),
    pickup_name: "China Delight - TEST ONLY",
    pickup_phone_number: "+18605550100",
    dropoff_address: formatUberAddress(order.address),
    // Never send the test checkout's customer contact data to Uber.
    dropoff_name: "Sandbox Test Recipient",
    dropoff_phone_number: "+18605550101",
    manifest_items: order.items.map(item => ({ name: item.name, quantity: item.quantity, size: "small" })),
    manifest_reference: order.number,
    external_id: order.id,
    manifest_total_value: order.totals.subtotal,
    dropoff_notes: order.driverNotes.slice(0, 280),
    deliverable_action: order.dropoff === "door" ? "deliverable_action_leave_at_door" : "deliverable_action_meet_at_door",
    tip: order.totals.tip,
    ...window,
    idempotency_key: order.id,
    test_specifications: { robo_courier_specification: { mode: "auto" } }
  };
}

export async function requestSandboxUberDriver(order: SandboxDeliveryOrder, fetcher: typeof fetch = fetch): Promise<{ id: string; tracking: DeliveryTracking; cost: number | null }> {
  const config = getUberDirectTestConfig();
  if (!canRequestUberSandbox() || !config || order.mode !== "uber" || order.payment !== "test_paid" || order.status !== "dispatching" || !order.readyAt) {
    throw new SandboxDispatchError("Uber sandbox dispatch is not enabled. No request was sent.", false);
  }
  let quoteId: string, token: string, window: UberPickupWindow;
  try {
    const distance = await requestDrivingDistance(process.env.GOOGLE_MAPS_API_KEY, order.address, fetcher);
    if (customerDeliveryFeeCents(distance) !== order.totals.deliveryFee) throw new Error("Delivery tier changed");
    window = pickupWindow(order.readyAt);
    const quoted = await requestUberQuoteDetails(config, order.address, fetcher, window);
    if (!quoted.quoteId || Date.parse(quoted.quote.expiresAt) <= Date.now()) throw new Error("Missing valid quote");
    quoteId = quoted.quoteId;
    token = await getUberAccessToken(config, fetcher);
  } catch {
    throw new SandboxDispatchError("Unable to verify mileage or obtain a fresh Uber quote. No driver was requested.", false);
  }
  // The operator must explicitly enable Uber sandbox writes, confirm Test
  // credentials and click Request Driver. Always request Robo Courier and
  // never retry an ambiguous provider response automatically.
  let raw: Record<string, unknown>;
  try {
    const response = await fetcher(`https://api.uber.com/v1/customers/${encodeURIComponent(config.customerId)}/deliveries`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(buildSandboxDispatchPayload(order, quoteId, window)),
      cache: "no-store", signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error("Provider response not confirmed");
    raw = await response.json();
  } catch {
    throw new SandboxDispatchError("Uber did not confirm the request. Check the Uber TEST dashboard before taking any further action.", true);
  }
  if (!raw || raw.live_mode !== false || raw.kind !== "delivery" || typeof raw.id !== "string" || !validTestDeliveryId(raw.id) ||
      typeof raw.status !== "string" || !Object.prototype.hasOwnProperty.call(deliveryStatusLabels, raw.status)) {
    throw new SandboxDispatchError("Uber response was not verifiably sandbox. Check the Uber dashboard. Do not request another driver.", true);
  }
  const status = raw.status as DeliveryTracking["status"];
  const complete = raw.complete === true || ["delivered", "canceled", "returned"].includes(status);
  return { id: raw.id, cost: typeof raw.fee === "number" && Number.isSafeInteger(raw.fee) && raw.fee >= 0 ? raw.fee : null,
    tracking: { status, complete, trackingUrl: safeUberTrackingUrl(raw.tracking_url),
      estimatedArrivalAt: !complete && typeof raw.dropoff_eta === "string" && Number.isFinite(Date.parse(raw.dropoff_eta)) ? raw.dropoff_eta : null } };
}
