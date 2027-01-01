import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { customerFieldError, priceCheckoutItems } from "@/lib/checkout-items";
import { deliveryContactError, deliveryPreviewTotals } from "@/lib/delivery-checkout-preview";
import { deliveryMinimumRemainingCents } from "@/lib/delivery-pricing";
import { calculateCart, formatPrice } from "@/lib/pricing";
import { getDeliveryWorkflowMode, canCreateTestOrders, canRequestUberSandbox } from "@/lib/delivery-workflow-mode";
import { requestWorkflowQuote } from "@/lib/delivery-workflow-quote";
import { getUberDirectTestConfig, parseDeliveryAddress } from "@/lib/uber-direct";
import { readTestDeliveryTracking } from "@/lib/delivery-tracking";
import { withSandboxOrders } from "@/lib/delivery-sandbox-store";
import { requestSandboxUberDriver, SandboxDispatchError } from "@/lib/delivery-sandbox-dispatch";
import type { SandboxAdminOrder, SandboxCustomerOrder, SandboxDeliveryOrder } from "@/lib/delivery-sandbox-types";
import type { CartItem } from "@/types";

export class SandboxOrderError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); }
}
const stamp = () => new Date().toISOString();
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const safeNotes = (value: unknown) => typeof value === "string" && value.length <= 500 ? value.trim() : null;
function getMode() {
  const mode = getDeliveryWorkflowMode();
  if (!canCreateTestOrders(mode)) throw new SandboxOrderError("Test ordering is disabled. Configure DELIVERY_TEST_MODE first.", 404);
  return mode;
}
export function adminOrder(order: SandboxDeliveryOrder): SandboxAdminOrder {
  const { requestId, requestFingerprint, trackingToken, ...rest } = order;
  return rest;
}
export function customerOrder(order: SandboxDeliveryOrder): SandboxCustomerOrder {
  const { id, number, mode, createdAt, status, payment, totals, quote, readyAt, tracking } = order;
  return { id, number, mode, createdAt, status, payment, totals, quote, readyAt, tracking };
}
function publicReceipt(order: SandboxDeliveryOrder) {
  return { id: order.id, number: order.number, trackingToken: order.trackingToken };
}
function ensureOrder(orders: SandboxDeliveryOrder[], id: string) {
  const order = orders.find(o => o.id === id);
  if (!order) throw new SandboxOrderError("Test order not found.", 404);
  return order;
}
function isTrackingToken(order: SandboxDeliveryOrder, token: string) {
  return /^[a-f0-9]{64}$/.test(token) && timingSafeEqual(Buffer.from(token), Buffer.from(order.trackingToken));
}
export async function createSandboxOrder(input: Record<string, unknown>) {
  const mode = getMode();
  const requestId = input.requestId;
  if (typeof requestId !== "string" || !uuid.test(requestId) || input.confirmTestPayment !== true) throw new SandboxOrderError("Confirm simulated payment to create a test order.");
  const address = parseDeliveryAddress(input.address);
  if (!address) throw new SandboxOrderError("Enter a valid delivery address.");
  const rawContact = input.contact as Record<string, unknown> | undefined;
  if (!rawContact || typeof rawContact.name !== "string" || typeof rawContact.email !== "string" || typeof rawContact.phone !== "string") throw new SandboxOrderError("Enter your test contact details.");
  const contact = { name: rawContact.name.trim(), email: rawContact.email.trim(), phone: rawContact.phone.trim() };
  const fieldError = customerFieldError(contact) || deliveryContactError(contact);
  if (fieldError) throw new SandboxOrderError(fieldError);
  if (!Array.isArray(input.items) || !input.items.length) throw new SandboxOrderError("Add items to your cart.");
  const priced = priceCheckoutItems(input.items as CartItem[]);
  if (!priced.ok) throw new SandboxOrderError(priced.error);
  const remaining = deliveryMinimumRemainingCents(calculateCart(priced.items).subtotal);
  if (remaining) throw new SandboxOrderError(`Add ${formatPrice(remaining / 100)} more in food to qualify.`, 422);
  const tip = input.tipCents;
  if (typeof tip !== "number" || !Number.isSafeInteger(tip) || tip < 0 || tip > 99999999) throw new SandboxOrderError("Enter a valid test tip.");
  const driverNotes = safeNotes(input.driverNotes), kitchenNotes = safeNotes(input.kitchenNotes);
  if (driverNotes === null || kitchenNotes === null || !["meet", "door"].includes(String(input.dropoff))) throw new SandboxOrderError("Check the delivery instructions.");
  const dropoff = input.dropoff as "meet" | "door";
  const expectedTotal = input.expectedTotalCents;
  if (typeof expectedTotal !== "number" || !Number.isSafeInteger(expectedTotal) || expectedTotal < 0) throw new SandboxOrderError("Review the order total.");
  const fingerprint = hash(JSON.stringify({ mode, address, contact, items: priced.items, tip, driverNotes, kitchenNotes, dropoff, expectedTotal }));
  return withSandboxOrders(async orders => {
    // A client retry after a lost response must not create a second paid order.
    const previous = orders.find(order => order.requestId === requestId);
    if (previous) {
      if (previous.requestFingerprint !== fingerprint) throw new SandboxOrderError("This test payment was already used for another order.", 409);
      return publicReceipt(previous);
    }
    let quote;
    try { quote = await requestWorkflowQuote(address); }
    catch { throw new SandboxOrderError("Could not reverify delivery. Check availability again; no payment recorded.", 422); }
    const totals = deliveryPreviewTotals(priced.items, tip, quote.customerFeeCents);
    if (totals.total !== expectedTotal) throw new SandboxOrderError("The test total changed. Refresh the quote and review your order.", 409);
    const now = stamp();
    const order: SandboxDeliveryOrder = {
      id: randomUUID(), number: `TEST-D-${String(orders.length + 1).padStart(3, "0")}`, requestId,
      requestFingerprint: fingerprint, trackingToken: randomBytes(32).toString("hex"),
      mode, createdAt: now, updatedAt: now, status: "new", payment: "test_paid",
      contact, address, items: priced.items, driverNotes, kitchenNotes, dropoff,
      totals: { ...totals, total: expectedTotal, deliveryFee: quote.customerFeeCents },
      quote, prepMinutes: null, readyAt: null, tracking: null, uberDeliveryId: null,
      providerCostCents: null, dispatchError: null
    };
    orders.push(order);
    return publicReceipt(order);
  });
}
export async function listSandboxOrders() {
  getMode();
  return withSandboxOrders(orders => orders.slice().reverse().map(adminOrder), false);
}
export async function getSandboxAdminOrder(id: string) {
  getMode();
  return withSandboxOrders(orders => adminOrder(ensureOrder(orders, id)), false);
}
export async function getSandboxCustomerOrder(id: string, token: string) {
  const mode = getMode();
  let order = await withSandboxOrders(orders => {
    const o = ensureOrder(orders, id);
    if (!isTrackingToken(o, token)) throw new SandboxOrderError("Test order not found.", 404);
    return o;
  }, false);
  if (mode === "uber" && order.mode === "uber" && order.uberDeliveryId && order.status === "dispatched") {
    try { order = await refreshSandboxTracking(order.id); } catch { /* preserve last verified state */ }
  }
  return customerOrder(order);
}
async function refreshSandboxTracking(id: string) {
  const order = await withSandboxOrders(orders => ensureOrder(orders, id), false);
  const config = getUberDirectTestConfig();
  if (getMode() !== "uber" || order.mode !== "uber" || !order.uberDeliveryId || !config) throw new SandboxOrderError("No Uber sandbox delivery to refresh.", 409);
  const tracking = await readTestDeliveryTracking(config, order.uberDeliveryId).catch(() => { throw new SandboxOrderError("Uber tracking is unavailable; try again.", 502); });
  return withSandboxOrders(orders => {
    const current = ensureOrder(orders, id);
    if (current.status !== "dispatched") return current;
    current.tracking = tracking;
    if (tracking.status === "delivered") current.status = "delivered";
    // A failed provider delivery is not silently marked refunded. The
    // merchant can review it separately; simulated payments aren't real.
    if (tracking.status === "canceled" || tracking.status === "returned") current.status = "canceled";
    current.updatedAt = stamp();
    return current;
  });
}
const mockStatuses = ["pending", "pickup", "pickup_complete", "dropoff", "delivered"] as const;
export async function actOnSandboxOrder(id: string, action: unknown, prep: unknown): Promise<SandboxAdminOrder> {
  const mode = getMode();
  if (action === "refresh") return adminOrder(await refreshSandboxTracking(id));
  if (action === "dispatch") {
    const order = await withSandboxOrders(orders => {
      const o = ensureOrder(orders, id);
      if (o.mode !== mode || o.status !== "accepted" || o.payment !== "test_paid") throw new SandboxOrderError("Accept the test-paid order before requesting a driver.", 409);
      if (o.mode === "uber" && !canRequestUberSandbox()) throw new SandboxOrderError("Uber sandbox writes are disabled. Use mock mode or explicitly enable Robo Courier.", 409);
      o.status = "dispatching"; o.dispatchError = null; o.updatedAt = stamp();
      return o;
    });
    if (order.mode === "mock") {
      return withSandboxOrders(orders => {
        const o = ensureOrder(orders, id);
        o.status = "dispatched"; o.tracking = { status: "pending", complete: false, trackingUrl: null, estimatedArrivalAt: new Date(Math.max(Date.now(), Date.parse(o.readyAt ?? "")) + 20 * 60_000).toISOString() };
        o.updatedAt = stamp();
        return adminOrder(o);
      });
    }
    let result;
    try { result = await requestSandboxUberDriver(order); }
    catch (error) {
      await withSandboxOrders(orders => {
        const o = ensureOrder(orders, id);
        o.status = error instanceof SandboxDispatchError && !error.ambiguous ? "accepted" : "dispatch_unknown";
        o.dispatchError = error instanceof SandboxDispatchError ? error.message : "Request outcome unknown. Consult the Uber test dashboard.";
        o.updatedAt = stamp();
      });
      throw new SandboxOrderError(error instanceof SandboxDispatchError ? error.message : "Request outcome unknown.", 502);
    }
    return withSandboxOrders(orders => {
      const o = ensureOrder(orders, id); o.uberDeliveryId = result.id; o.tracking = result.tracking;
      o.status = result.tracking.status === "delivered" ? "delivered" : ["canceled", "returned"].includes(result.tracking.status) ? "canceled" : "dispatched";
      o.providerCostCents = result.cost; o.updatedAt = stamp();
      return adminOrder(o);
    });
  }
  return withSandboxOrders(orders => {
    const o = ensureOrder(orders, id);
    if (o.mode !== mode) throw new SandboxOrderError("Switch back to the mode used for this order.", 409);
    if (action === "accept") {
      if (o.status !== "new" || o.payment !== "test_paid" || typeof prep !== "number" || !Number.isInteger(prep) || prep < 5 || prep > 120) throw new SandboxOrderError("Choose 5–120 minutes for a new test-paid order.", 409);
      o.prepMinutes = prep; o.readyAt = new Date(Date.now() + prep * 60_000).toISOString(); o.status = "accepted";
    } else if (action === "reject") {
      if (!["new", "accepted"].includes(o.status)) throw new SandboxOrderError("Cannot reject a delivery after a driver request.", 409);
      o.status = "canceled"; o.payment = "test_refunded";
    } else if (action === "advance_mock") {
      if (o.mode !== "mock" || o.status !== "dispatched" || !o.tracking) throw new SandboxOrderError("Only an active mock delivery can be advanced.", 409);
      const index = mockStatuses.findIndex(s => s === o.tracking!.status);
      const status = mockStatuses[index + 1];
      if (!status) throw new SandboxOrderError("No next status.", 409);
      o.tracking.status = status;
      if (status === "delivered") { o.status = "delivered"; o.tracking.complete = true; o.tracking.estimatedArrivalAt = null; }
    } else throw new SandboxOrderError("Unknown test action.");
    o.updatedAt = stamp();
    return adminOrder(o);
  });
}
