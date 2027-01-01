import test from "node:test";
import assert from "node:assert/strict";
import { requestSandboxUberDriver, buildSandboxDispatchPayload, SandboxDispatchError, pickupWindow } from "@/lib/delivery-sandbox-dispatch";
import type { SandboxDeliveryOrder } from "@/lib/delivery-sandbox-types";
const order = {
  id: "test-order-id", number: "TEST-D-001", mode: "uber", payment: "test_paid", status: "dispatching",
  address: { street: "123 Sample St", city: "Winsted", state: "CT", zip: "06098", unit: "" },
  contact: { name: "Private Name", phone: "8605550199", email: "test@example.com" },
  readyAt: "2030-01-01T00:00:00Z", totals: { deliveryFee: 599, tip: 300, subtotal: 3000 },
  items: [{ name: "Test Item", quantity: 2 }], driverNotes: "Test notes", dropoff: "door"
} as SandboxDeliveryOrder;
test("sandbox payload contains Robo Courier, stable idempotency, pickup window, and no checkout contact", () => {
  const window = pickupWindow(order.readyAt!, Date.parse("2029-12-31T23:50:00Z"));
  const payload = buildSandboxDispatchPayload(order, "dqt_test", window);
  assert.deepEqual(payload.test_specifications, { robo_courier_specification: { mode: "auto" } });
  assert.equal(payload.idempotency_key, order.id);
  assert.equal(payload.tip, 300);
  assert.equal(payload.deliverable_action, "deliverable_action_leave_at_door");
  assert.equal(payload.pickup_ready_dt, window.pickup_ready_dt);
  assert.ok(Date.parse(payload.pickup_deadline_dt) - Date.parse(payload.pickup_ready_dt) >= 10 * 60_000);
  assert.ok(!JSON.stringify(payload).includes("Private Name"));
  assert.ok(!JSON.stringify(payload).includes("8605550199"));
});
test("sandbox dispatch requires explicit enablement, checks route and quote, and locks ambiguous outcomes", async () => {
  const old = { ...process.env };
  const settings = { NODE_ENV: "development", DELIVERY_TEST_MODE: "uber", UBER_ENVIRONMENT: "test", UBER_CLIENT_ID: "mock", UBER_CLIENT_SECRET: "mock", UBER_CUSTOMER_ID: "mock", GOOGLE_MAPS_API_KEY: "mock", UBER_SANDBOX_DISPATCH_ENABLED: "false" };
  try {
    Object.assign(process.env, settings);
    let count = 0;
    const noFetch = (async () => { count++; throw new Error("unexpected call"); }) as typeof fetch;
    await assert.rejects(() => requestSandboxUberDriver(order, noFetch), e => e instanceof SandboxDispatchError && !e.ambiguous);
    assert.equal(count, 0);
    process.env.UBER_SANDBOX_DISPATCH_ENABLED = "true";
    const calls: Array<[string, RequestInit | undefined]> = [];
    const mock = (live: boolean) => {
      const responses = [Response.json({ routes: [{ distanceMeters: 5000 }] }), Response.json({ access_token: "fake" }),
        Response.json({ kind: "delivery_quote", id: "dqt_test", fee: 799, currency: "usd", duration: 40, expires: "2030-01-01T00:00:00Z" }),
        Response.json({ access_token: "fake" }), Response.json({ id: "del_test", kind: "delivery", live_mode: live, status: "pending", fee: 1099, tracking_url: "https://www.ubereats.com/orders/mock" })];
      return (async (url: RequestInfo | URL, init?: RequestInit) => { calls.push([String(url), init]); const result = responses.shift(); assert.ok(result); return result; }) as typeof fetch;
    };
    const result = await requestSandboxUberDriver(order, mock(false));
    assert.equal(result.id, "del_test");
    assert.equal(calls.length, 5);
    assert.equal(calls[4][1]?.method, "POST");
    assert.ok(calls[4][0].endsWith("/deliveries"));
    assert.equal(result.cost, 1099);
    await assert.rejects(() => requestSandboxUberDriver(order, mock(true)), e => e instanceof SandboxDispatchError && e.ambiguous);
  } finally {
    for (const key of Object.keys(settings)) { if (old[key] === undefined) delete (process.env as Record<string,string|undefined>)[key]; else process.env[key] = old[key]; }
  }
});
