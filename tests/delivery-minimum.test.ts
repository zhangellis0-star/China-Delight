import test from "node:test";
import assert from "node:assert/strict";
import { deliveryMinimumRemainingCents } from "@/lib/delivery-pricing";
import { POST } from "@/app/api/delivery/quote/route";
import { getUberDirectTestConfig } from "@/lib/uber-direct";

test("food subtotal minimum includes exactly $25 and excludes tips, taxes and fees", () => {
  assert.equal(deliveryMinimumRemainingCents(0), 2500);
  assert.equal(deliveryMinimumRemainingCents(24.99), 1);
  assert.equal(deliveryMinimumRemainingCents(25), 0);
  assert.equal(deliveryMinimumRemainingCents(25.01), 0);
  assert.equal(deliveryMinimumRemainingCents(NaN), 2500);
});
test("quote API reprices menu and rejects below minimum before provider calls", async () => {
  const old = { ...process.env };
  Object.assign(process.env, { NODE_ENV: "development", UBER_ENVIRONMENT: "test", UBER_CLIENT_ID: "mock", UBER_CLIENT_SECRET: "mock", UBER_CUSTOMER_ID: "mock" });
  const previousFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = (async () => { requests++; throw new Error("unexpected provider request"); }) as typeof fetch;
  try {
    assert.ok(getUberDirectTestConfig());
    const address = { street: "123 Main St", unit: "", city: "Winsted", state: "CT", zip: "06098" };
    const request = new Request("http://localhost/api/delivery/quote", {
      method: "POST", body: JSON.stringify({ address, subtotal: 1000, tip: 1000, items: [{ menuItemId: "egg-roll", unitPrice: 1000, quantity: 1, customization: { size: "order" } }] })
    });
    const response = await POST(request);
    assert.equal(response.status, 422);
    assert.match((await response.json()).error, /more in food/);
    assert.equal(requests, 0);
    const noCart = await POST(new Request("http://localhost/api/delivery/quote", { method: "POST", body: JSON.stringify({ address, items: [] }) }));
    assert.equal(noCart.status, 400);
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = previousFetch;
    for (const key of ["NODE_ENV", "UBER_ENVIRONMENT", "UBER_CLIENT_ID", "UBER_CLIENT_SECRET", "UBER_CUSTOMER_ID"]) {
      if (old[key] === undefined) delete (process.env as Record<string, string | undefined>)[key];
      else process.env[key] = old[key];
    }
  }
});
