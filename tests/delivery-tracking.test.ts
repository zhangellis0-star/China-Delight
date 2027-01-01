import test from "node:test";
import assert from "node:assert/strict";
import { readTestDeliveryTracking, safeUberTrackingUrl, validTestDeliveryId } from "@/lib/delivery-tracking";
import { UberQuoteError } from "@/lib/uber-direct";
const config = { clientId: "mock", clientSecret: "mock", customerId: "mock" };
const id = "del_sample";
const trackingUrl = "https://www.ubereats.com/orders/mock";
const data = {
  id, kind: "delivery", status: "dropoff", complete: false, live_mode: false,
  tracking_url: trackingUrl, dropoff_eta: "2030-01-01T00:01:00Z",
  dropoff: { phone_number: "private", address: "private" },
  courier: { name: "private" }, fee: 799
};
const fetchWith = (record: object, calls: Array<[string, RequestInit | undefined]> = []) => (async (url: RequestInfo | URL, init?: RequestInit) => {
  calls.push([String(url), init]);
  return calls.length === 1 ? Response.json({ access_token: "mock-token" }) : Response.json(record);
}) as typeof fetch;
test("read-only tracking returns only safe customer status, ETA and original Uber link", async () => {
  const calls: Array<[string, RequestInit | undefined]> = [];
  assert.deepEqual(await readTestDeliveryTracking(config, id, fetchWith(data, calls)), {
    status: "dropoff", complete: false, estimatedArrivalAt: data.dropoff_eta, trackingUrl
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1][0], "https://api.uber.com/v1/customers/mock/deliveries/del_sample");
  assert.equal(calls[1][1]?.method, "GET");
  assert.equal(validTestDeliveryId("dqt_sample"), false);
  assert.equal(validTestDeliveryId("del_../../other"), false);
});
test("production or mismatched deliveries fail closed", async () => {
  for (const record of [{ ...data, live_mode: true }, { ...data, live_mode: undefined }, { ...data, id: "del_other" }]) {
    await assert.rejects(readTestDeliveryTracking(config, id, fetchWith(record)), error => error instanceof UberQuoteError && error.kind === "unavailable");
  }
});
test("untrusted URLs are omitted, completed deliveries no longer show an ETA", async () => {
  for (const link of ["javascript:alert(1)", "http://uber.com", "https://uber.com.evil.example", "https://uber.com@evil.example", "https://bad@uber.com"]) assert.equal(safeUberTrackingUrl(link), null);
  assert.deepEqual(await readTestDeliveryTracking(config, id, fetchWith({ ...data, status: "delivered", tracking_url: "https://evil.example" })), {
    status: "delivered", complete: true, estimatedArrivalAt: null, trackingUrl: null
  });
});
