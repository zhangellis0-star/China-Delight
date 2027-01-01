import assert from "node:assert/strict";
import test from "node:test";
import { customerDeliveryFeeCents, METERS_PER_MILE } from "@/lib/delivery-pricing";
import { getCustomerDeliveryQuote, requestDrivingDistance, DeliveryMileageError } from "@/lib/delivery-quote";
import { parseDeliveryAddress } from "@/lib/uber-direct";

const address = parseDeliveryAddress({
  street: "338 Main St", unit: "Suite 1", city: "Winsted", state: "CT", zip: "06098"
})!;
const config = { clientId: "test-id", clientSecret: "test-secret", customerId: "test-customer" };

function mockProvider(responses: Response[], calls: Array<[string, RequestInit | undefined]> = []) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push([String(input), init]);
    const response = responses.shift();
    assert.ok(response, "Unexpected external request");
    return response;
  }) as typeof fetch;
}

test("distance tiers include exactly 5 and 9 miles and reject even slightly over 9", () => {
  assert.equal(customerDeliveryFeeCents(0), 599);
  assert.equal(customerDeliveryFeeCents(5 * METERS_PER_MILE), 599);
  assert.equal(customerDeliveryFeeCents(5 * METERS_PER_MILE + 0.01), 899);
  assert.equal(customerDeliveryFeeCents(9 * METERS_PER_MILE), 899);
  assert.equal(customerDeliveryFeeCents(9 * METERS_PER_MILE + 0.01), null);
  assert.equal(customerDeliveryFeeCents(-1), null);
  assert.equal(customerDeliveryFeeCents(NaN), null);
  assert.equal(customerDeliveryFeeCents(Infinity), null);
});

test("Google receives a driving route request from the fixed pickup location and returns meters", async () => {
  const calls: Array<[string, RequestInit | undefined]> = [];
  const distance = await requestDrivingDistance("test-key", address, mockProvider([
    Response.json({ routes: [{ distanceMeters: 8047 }] })
  ], calls));
  assert.equal(distance, 8047);
  assert.equal(calls[0][0], "https://routes.googleapis.com/directions/v2:computeRoutes");
  const body = JSON.parse(String(calls[0][1]?.body));
  assert.equal(body.travelMode, "DRIVE");
  assert.equal(body.routingPreference, "TRAFFIC_UNAWARE");
  assert.equal(body.origin.address, "200 New Hartford Rd, Winsted, CT 06098, USA");
  assert.equal(body.destination.address, "338 Main St, Winsted, CT 06098, USA");
  assert.equal(body.computeAlternativeRoutes, false);
  assert.equal(new Headers(calls[0][1]?.headers).get("X-Goog-Api-Key"), "test-key");
});

test("addresses beyond nine miles never request an Uber quote", async () => {
  const calls: Array<[string, RequestInit | undefined]> = [];
  await assert.rejects(
    getCustomerDeliveryQuote(config, address, "test-key", mockProvider([
      Response.json({ routes: [{ distanceMeters: 14485 }] })
    ], calls)),
    (error) => error instanceof DeliveryMileageError && error.kind === "outside_area"
  );
  assert.equal(calls.length, 1);
});

test("no mapping key or unverified address fails closed", async () => {
  const calls: Array<[string, RequestInit | undefined]> = [];
  await assert.rejects(
    getCustomerDeliveryQuote(config, address, "", mockProvider([], calls)),
    (error) => error instanceof DeliveryMileageError && error.kind === "config"
  );
  assert.equal(calls.length, 0);
  for (const result of [
    { routes: [], geocodingResults: {} },
    { routes: [{ distanceMeters: 4000 }], geocodingResults: { destination: { partialMatch: true } } },
    { routes: [{ distanceMeters: 4000 }], geocodingResults: { destination: { geocoderStatus: { code: 5 } } } }
  ]) {
    await assert.rejects(
      requestDrivingDistance("test-key", address, mockProvider([Response.json(result)])),
      (error) => error instanceof DeliveryMileageError && error.kind === "address"
    );
  }
  await assert.rejects(
    requestDrivingDistance("test-key", address, mockProvider([Response.json({ routes: [{ distanceMeters: "4000" }] })])),
    (error) => error instanceof DeliveryMileageError && error.kind === "upstream"
  );
});

test("eligible addresses return only the customer price and estimated delivery time, not Uber's cost", async () => {
  for (const [distanceMeters, customerFeeCents] of [[8046, 599], [8047, 899], [14484, 899]]) {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const quote = await getCustomerDeliveryQuote(config, address, "test-key", mockProvider([
      Response.json({ routes: [{ distanceMeters }] }),
      Response.json({ access_token: "mock-token" }),
      Response.json({
        kind: "delivery_quote", id: "dqt_test", fee: 799, currency: "usd",
        duration: 49, pickup_duration: 18, dropoff_eta: "2030-01-01T00:30:00Z", expires: "2030-01-01T00:00:00Z"
      })
    ], calls));
    assert.deepEqual(quote, { distanceMeters, customerFeeCents, durationMinutes: 49, estimatedArrivalAt: "2030-01-01T00:30:00Z", expiresAt: "2030-01-01T00:00:00Z" });
    assert.equal(calls.length, 3);
    assert.ok(calls[2][0].endsWith("/delivery_quotes"));
    assert.equal("feeCents" in quote, false);
  }
});

test("diagnoses a successful HTTP route reply with an omitted distance without guessing zero miles", async () => {
  await assert.rejects(
    requestDrivingDistance("test-key", address, mockProvider([Response.json({ routes: [{}] })])),
    error => error instanceof DeliveryMileageError && error.kind === "upstream" && error.stage === "distance"
  );
  await assert.rejects(
    requestDrivingDistance("test-key", address, mockProvider([Response.json({ routes: [{ distanceMeters: 4000 }], geocodingResults: { origin: { partialMatch: true } } })])),
    error => error instanceof DeliveryMileageError && error.stage === "pickup_geocode"
  );
  await assert.rejects(
    requestDrivingDistance("test-key", address, (async () => { throw new Error("fixture timeout"); }) as typeof fetch),
    error => error instanceof DeliveryMileageError && error.stage === "transport"
  );
});
