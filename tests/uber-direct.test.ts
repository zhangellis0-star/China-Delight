import assert from "node:assert/strict";
import test from "node:test";
import { formatUberAddress, getUberDirectTestConfig, parseDeliveryAddress, requestUberDeliveryQuote, UberQuoteError } from "@/lib/uber-direct";
import type { UberDirectTestConfig } from "@/lib/uber-direct";

const env = {
  NODE_ENV: "development", UBER_ENVIRONMENT: "test",
  UBER_CLIENT_ID: "test-id", UBER_CLIENT_SECRET: "test-secret", UBER_CUSTOMER_ID: "test-customer"
};
const config: UberDirectTestConfig = { clientId: "test-id", clientSecret: "test-secret", customerId: "test-customer" };
const address = parseDeliveryAddress({ street: "338 Main St", unit: "Suite 1", city: "Winsted", state: "CT", zip: "06098" })!;
const sampleQuote = {
  kind: "delivery_quote", id: "dqt_test", fee: 799, currency: "usd",
  duration: 49, pickup_duration: 18, dropoff_eta: "2030-01-01T00:30:00Z", expires: "2030-01-01T00:00:00Z"
};
const mockFetch = (responses: Response[], calls: Array<[string, RequestInit | undefined]> = []) =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push([String(input), init]);
    const response = responses.shift();
    assert.ok(response);
    return response;
  }) as typeof fetch;

test("test-mode credentials only enable local development; production and missing values fail closed", () => {
  assert.deepEqual(getUberDirectTestConfig(env), config);
  assert.equal(getUberDirectTestConfig({ ...env, NODE_ENV: "production" }), null);
  assert.equal(getUberDirectTestConfig({ ...env, UBER_ENVIRONMENT: "production" }), null);
  assert.equal(getUberDirectTestConfig({ ...env, UBER_CUSTOMER_ID: "" }), null);
  assert.equal(getUberDirectTestConfig({}), null);
});

test("validate and normalize Connecticut addresses without accepting alternate states", () => {
  assert.deepEqual(address, { street: "338 Main St", unit: "Suite 1", city: "Winsted", state: "CT", zip: "06098" });
  assert.equal(parseDeliveryAddress({ ...address, street: "" }), null);
  assert.equal(parseDeliveryAddress({ ...address, street: "some\nplace" }), null);
  assert.equal(parseDeliveryAddress({ ...address, street: "x".repeat(151) }), null);
  assert.equal(parseDeliveryAddress({ ...address, state: "NY" }), null);
  assert.equal(parseDeliveryAddress({ ...address, zip: "6098" }), null);
  assert.equal(parseDeliveryAddress({ ...address, zip: 6098 }), null);
  assert.equal(parseDeliveryAddress(null), null);
  assert.deepEqual(JSON.parse(formatUberAddress(address)), {
    street_address: ["338 Main St", "Suite 1"], city: "Winsted", state: "CT", zip_code: "06098", country: "US"
  });
});

test("quote requests authenticate server-side and only request a quote, exposing no token or provider ID", async () => {
  const calls: Array<[string, RequestInit | undefined]> = [];
  const result = await requestUberDeliveryQuote(config, address, mockFetch([
    Response.json({ access_token: "mock-token" }), Response.json(sampleQuote)
  ], calls));
  assert.deepEqual(result, { feeCents: 799, durationMinutes: 49, pickupMinutes: 18, estimatedArrivalAt: sampleQuote.dropoff_eta, expiresAt: sampleQuote.expires });
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], "https://auth.uber.com/oauth/v2/token");
  assert.equal((calls[0][1]?.body as URLSearchParams).get("scope"), "eats.deliveries");
  assert.equal(calls[1][0], "https://api.uber.com/v1/customers/test-customer/delivery_quotes");
  assert.equal((calls[1][1]?.headers as Record<string, string>).Authorization, "Bearer mock-token");
  const body = JSON.parse(String(calls[1][1]?.body));
  assert.equal(JSON.parse(body.pickup_address).street_address[0], "200 New Hartford Rd");
  assert.equal(JSON.parse(body.dropoff_address).street_address[0], "338 Main St");
});

test("wrong credentials stop before a quote is requested", async () => {
  const calls: Array<[string, RequestInit | undefined]> = [];
  await assert.rejects(
    requestUberDeliveryQuote(config, address, mockFetch([new Response("private info", { status: 401 })], calls)),
    (error) => error instanceof UberQuoteError && error.kind === "auth" && error.message === "auth"
  );
  assert.equal(calls.length, 1);
});

test("unavailable addresses and rate limiting are safe user-facing categories", async () => {
  for (const [status, kind] of [[400, "unavailable"], [429, "rate_limit"], [503, "upstream"], [403, "auth"]] as const) {
    await assert.rejects(
      requestUberDeliveryQuote(config, address, mockFetch([Response.json({ access_token: "token" }), new Response("private info", { status })])),
      (error) => error instanceof UberQuoteError && error.kind === kind
    );
  }
});

test("malformed quote values cannot show a false delivery price", async () => {
  for (const quote of [{ ...sampleQuote, fee: -1 }, { ...sampleQuote, fee: 1.5 }, { ...sampleQuote, currency: "cad" }, { ...sampleQuote, expires: "no-date" }]) {
    await assert.rejects(
      requestUberDeliveryQuote(config, address, mockFetch([Response.json({ access_token: "token" }), Response.json(quote)])),
      (error) => error instanceof UberQuoteError && error.kind === "upstream"
    );
  }
});
