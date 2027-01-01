import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getDeliveryWorkflowMode, canRequestUberSandbox } from "@/lib/delivery-workflow-mode";
import { makeMockDeliveryQuote } from "@/lib/delivery-workflow-quote";
import { priceCheckoutItems } from "@/lib/checkout-items";
import { deliveryPreviewTotals } from "@/lib/delivery-checkout-preview";
import type { CartItem } from "@/types";
const testEnv = { NODE_ENV: "development", UBER_ENVIRONMENT: "test", UBER_CLIENT_ID: "mock", UBER_CLIENT_SECRET: "mock", UBER_CUSTOMER_ID: "mock" };
test("workflow is disabled in production even with all sandbox flags", () => {
  for (const mode of ["mock", "uber"]) {
    assert.equal(getDeliveryWorkflowMode({ ...testEnv, NODE_ENV: "production", DELIVERY_TEST_MODE: mode }), null);
    assert.equal(canRequestUberSandbox({ ...testEnv, NODE_ENV: "production", DELIVERY_TEST_MODE: mode, UBER_SANDBOX_DISPATCH_ENABLED: "true" }), false);
  }
  assert.equal(getDeliveryWorkflowMode({ ...testEnv }), "quote");
  assert.equal(getDeliveryWorkflowMode({ NODE_ENV: "development", DELIVERY_TEST_MODE: "mock" }), "mock");
  assert.equal(canRequestUberSandbox({ ...testEnv, DELIVERY_TEST_MODE: "uber" }), false);
  assert.equal(canRequestUberSandbox({ ...testEnv, DELIVERY_TEST_MODE: "uber", UBER_SANDBOX_DISPATCH_ENABLED: "true" }), true);
});
test("simulated miles obey both real pricing tiers and reject over nine miles", () => {
  assert.equal(makeMockDeliveryQuote(5).customerFeeCents, 599);
  assert.equal(makeMockDeliveryQuote(5.01).customerFeeCents, 899);
  assert.equal(makeMockDeliveryQuote(9).customerFeeCents, 899);
  assert.throws(() => makeMockDeliveryQuote(9.01));
  assert.throws(() => makeMockDeliveryQuote(NaN));
});
test("offline test order workflow is durable, repriced, idempotent, paid, private, and advanced only by admin actions", async () => {
  const cwd = process.cwd();
  const dir = await mkdtemp(path.join(tmpdir(), "cd-test-order-"));
  const old = { ...process.env };
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    process.chdir(dir);
    Object.assign(process.env, { NODE_ENV: "development", DELIVERY_TEST_MODE: "mock", DELIVERY_TEST_MAPS: "offline", DELIVERY_TEST_DISTANCE_MILES: "3", DELIVERY_TEST_ADMIN_PASSWORD: "local-test-fixture" });
    globalThis.fetch = (async () => { calls++; throw new Error("Network call in mock mode"); }) as typeof fetch;
    const { createSandboxOrder, listSandboxOrders, getSandboxCustomerOrder, actOnSandboxOrder } = await import("@/lib/delivery-sandbox-orders");
    const { isSandboxAdmin, signSandboxAdmin, sandboxPasswordMatches } = await import("@/lib/delivery-sandbox-auth");
    assert.ok(sandboxPasswordMatches("local-test-fixture"));
    assert.ok(isSandboxAdmin(signSandboxAdmin()));
    assert.equal(isSandboxAdmin(signSandboxAdmin(Date.now() - 24 * 60 * 60 * 1000)), false);
    assert.equal(sandboxPasswordMatches("wrong"), false);
    const items = [{ cartId: "one", menuItemId: "egg-roll", quantity: 12, customization: { size: "order" }, unitPrice: 1 }] as CartItem[];
    const priced = priceCheckoutItems(items); assert.ok(priced.ok);
    const expected = deliveryPreviewTotals(priced.items, 300, 599).total!;
    const input = { requestId: randomUUID(), confirmTestPayment: true, contact: { name: "Test Person", email: "test@example.com", phone: "8605550100" },
      address: { street: "123 Sample St", city: "Winsted", state: "CT", zip: "06098", unit: "" },
      items, driverNotes: "Sample driver note", kitchenNotes: "Sample kitchen note", dropoff: "door", tipCents: 300, expectedTotalCents: expected };
    await assert.rejects(() => createSandboxOrder({ ...input, confirmTestPayment: false }), /Confirm simulated payment/);
    await assert.rejects(() => createSandboxOrder({ ...input, expectedTotalCents: 1 }), /total changed/);
    await assert.rejects(() => createSandboxOrder({ ...input, items: [{ ...items[0], quantity: 1, unitPrice: 1000 }] }), /more in food/);
    assert.equal((await listSandboxOrders()).length, 0);
    const receipt = await createSandboxOrder(input);
    assert.deepEqual(await createSandboxOrder(input), receipt);
    assert.equal((await listSandboxOrders()).length, 1);
    const order = (await listSandboxOrders())[0];
    assert.equal(order.payment, "test_paid"); assert.equal(order.totals.total, expected);
    assert.equal("trackingToken" in order, false);
    await assert.rejects(() => getSandboxCustomerOrder(receipt.id, "bad"), /not found/);
    const own = await getSandboxCustomerOrder(receipt.id, receipt.trackingToken);
    assert.equal("contact" in own, false); assert.equal("providerCostCents" in own, false);
    await assert.rejects(() => actOnSandboxOrder(receipt.id, "dispatch", null), /Accept the test-paid/);
    assert.equal((await actOnSandboxOrder(receipt.id, "accept", 20)).status, "accepted");
    assert.equal((await actOnSandboxOrder(receipt.id, "dispatch", null)).tracking?.status, "pending");
    await assert.rejects(() => actOnSandboxOrder(receipt.id, "dispatch", null), /Accept the test-paid/);
    await assert.rejects(() => actOnSandboxOrder(receipt.id, "reject", null), /Cannot reject/);
    for (const status of ["pickup","pickup_complete","dropoff","delivered"]) assert.equal((await actOnSandboxOrder(receipt.id, "advance_mock", null)).tracking?.status, status);
    assert.equal((await getSandboxCustomerOrder(receipt.id, receipt.trackingToken)).status, "delivered");
    const rejected = await createSandboxOrder({ ...input, requestId: randomUUID() });
    assert.equal((await actOnSandboxOrder(rejected.id, "reject", null)).payment, "test_refunded");
    assert.equal(calls, 0);
    assert.equal((await listSandboxOrders()).length, 2);
    process.env.DELIVERY_TEST_MODE = "";
    await assert.rejects(() => listSandboxOrders(), /disabled/);
  } finally {
    globalThis.fetch = originalFetch;
    process.chdir(cwd);
    for (const key of ["NODE_ENV","DELIVERY_TEST_MODE","DELIVERY_TEST_MAPS","DELIVERY_TEST_DISTANCE_MILES","DELIVERY_TEST_ADMIN_PASSWORD"]) {
      if (old[key] === undefined) delete (process.env as Record<string,string|undefined>)[key]; else process.env[key] = old[key];
    }
    await rm(dir, { recursive: true, force: true });
  }
});

test("local origin checks accept the actual loopback Host, not a foreign Origin", async () => {
  const { sameSandboxOrigin } = await import("@/lib/delivery-sandbox-http");
  const request = (origin: string) => new Request("http://localhost:3460/api/delivery/orders", { headers: { host: "127.0.0.1:3460", origin } });
  assert.ok(sameSandboxOrigin(request("http://127.0.0.1:3460")));
  assert.equal(sameSandboxOrigin(request("https://example.com")), false);
  assert.equal(sameSandboxOrigin(request("http://localhost:3460")), false);
});
