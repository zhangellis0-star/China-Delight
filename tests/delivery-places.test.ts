import test from "node:test";
import assert from "node:assert/strict";
import { suggestDeliveryAddresses, resolveDeliveryAddress, addressFromPlaceComponents, PlacesError } from "@/lib/delivery-places";
const token = "3519edfe-0f75-4a30-bfe4-7cbd89340b2c";
const parts = [
  { longText: "123", types: ["street_number"] },
  { longText: "Main Street", types: ["route"] },
  { longText: "Winsted", types: ["locality"] },
  { longText: "Connecticut", shortText: "CT", types: ["administrative_area_level_1"] },
  { longText: "United States", shortText: "US", types: ["country"] },
  { longText: "06098", types: ["postal_code"] }
];
test("autocomplete is server-side, geographically biased and uses a limited response mask", async () => {
  const calls: Array<[string, RequestInit | undefined]> = [];
  const fetcher = (async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push([String(url), init]);
    return Response.json({ suggestions: [
      { placePrediction: { placeId: "sample_id", text: { text: "123 Main Street, Winsted, CT" } } },
      { queryPrediction: { text: { text: "unwanted" } } }
    ] });
  }) as typeof fetch;
  assert.deepEqual(await suggestDeliveryAddresses("mock-key", "123 Main", token, fetcher), [{ id: "sample_id", text: "123 Main Street, Winsted, CT" }]);
  assert.equal(calls[0][0], "https://places.googleapis.com/v1/places:autocomplete");
  assert.equal(new Headers(calls[0][1]?.headers).get("X-Goog-Api-Key"), "mock-key");
  const body = JSON.parse(String(calls[0][1]?.body));
  assert.deepEqual(body.includedRegionCodes, ["us"]);
  assert.equal(body.sessionToken, token);
  assert.ok(body.locationBias);
});
test("place selection resolves actual address components and preserves session token", async () => {
  const fetcher = (async (url: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(url), "https://places.googleapis.com/v1/places/sample_id?sessionToken=" + token);
    assert.equal(init?.method, "GET");
    assert.equal(new Headers(init?.headers).get("X-Goog-FieldMask"), "addressComponents");
    return Response.json({ addressComponents: parts });
  }) as typeof fetch;
  assert.deepEqual(await resolveDeliveryAddress("mock-key", "sample_id", token, fetcher), { street: "123 Main Street", unit: "", city: "Winsted", state: "CT", zip: "06098" });
  assert.equal(addressFromPlaceComponents(parts.filter(p => !p.types.includes("street_number"))), null);
  assert.equal(addressFromPlaceComponents(parts.map(p => p.shortText === "CT" ? { ...p, shortText: "NY" } : p)), null);
});
test("missing key or invalid session never calls Google", async () => {
  const noFetch = (async () => { throw new Error("unexpected request"); }) as typeof fetch;
  await assert.rejects(suggestDeliveryAddresses("", "123 Main", token, noFetch), e => e instanceof PlacesError && e.kind === "config");
  await assert.rejects(suggestDeliveryAddresses("key", "123 Main", "bad", noFetch), e => e instanceof PlacesError && e.kind === "address");
});
