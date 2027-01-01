import test from "node:test";
import assert from "node:assert/strict";
import { readGoogleMapsFailure, googleMapsFailureHint } from "@/lib/google-maps-error";
import { PlacesError, suggestDeliveryAddresses } from "@/lib/delivery-places";
import { DeliveryMileageError, requestDrivingDistance } from "@/lib/delivery-quote";
import { usesGoogleDeliveryMaps, canRequestUberSandbox } from "@/lib/delivery-workflow-mode";
import { requestWorkflowQuote } from "@/lib/delivery-workflow-quote";
import type { DeliveryAddress } from "@/lib/uber-direct";

const destination: DeliveryAddress = { street: "200 New Hartford Road", city: "Winsted", state: "CT", zip: "06098", unit: "" };
const denied = () => Response.json({ error: { status: "PERMISSION_DENIED", message: "Private key or other sensitive metadata must never appear in diagnostics", details: [{
  "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "ACCESS_DENIED", metadata: { consumer: "private project" }
}] } }, { status: 403 });

test("Google denial retains only safe diagnostic codes, not raw response text or metadata", async () => {
  const expected = { httpStatus: 403, status: "PERMISSION_DENIED", reason: "ACCESS_DENIED" };
  assert.deepEqual(await readGoogleMapsFailure(denied()), expected);
  assert.match(googleMapsFailureHint(expected), /billing/);
  const fetcher = (async () => denied()) as typeof fetch;
  await assert.rejects(suggestDeliveryAddresses("sample-key", "200 New Hartford", "3519edfe-0f75-4a30-bfe4-7cbd89340b2c", fetcher), err =>
    err instanceof PlacesError && err.kind === "config" && err.failure?.reason === "ACCESS_DENIED");
  await assert.rejects(requestDrivingDistance("sample-key", destination, fetcher), err =>
    err instanceof DeliveryMileageError && err.kind === "config" && err.failure?.reason === "ACCESS_DENIED");
});

test("real maps are independently enabled only for development; mock remains offline by default", () => {
  const env = { NODE_ENV: "development", DELIVERY_TEST_MODE: "mock" };
  assert.equal(usesGoogleDeliveryMaps(env), false);
  assert.equal(usesGoogleDeliveryMaps({ ...env, DELIVERY_TEST_MAPS: "google" }), true);
  assert.equal(usesGoogleDeliveryMaps({ ...env, DELIVERY_TEST_MAPS: "google", NODE_ENV: "production" }), false);
  assert.equal(canRequestUberSandbox({ ...env, DELIVERY_TEST_MAPS: "google", UBER_SANDBOX_DISPATCH_ENABLED: "true" }), false);
});

test("real map + mock driver quote requests only Routes and never falls back to a fake distance on error", async () => {
  const old = { ...process.env };
  Object.assign(process.env, { NODE_ENV: "development", DELIVERY_TEST_MODE: "mock", DELIVERY_TEST_MAPS: "google", GOOGLE_MAPS_API_KEY: "fixture-key" });
  try {
    const calls: string[] = [];
    const routes = (distance: number) => (async (url: RequestInfo | URL) => {
      calls.push(String(url));
      return Response.json({ routes: [{ distanceMeters: distance }] });
    }) as typeof fetch;
    const low = await requestWorkflowQuote(destination, routes(8000));
    assert.equal(low.distanceMeters, 8000);
    assert.equal(low.customerFeeCents, 599);
    const high = await requestWorkflowQuote(destination, routes(10000));
    assert.equal(high.customerFeeCents, 899);
    await assert.rejects(requestWorkflowQuote(destination, routes(15000)), e => e instanceof DeliveryMileageError && e.kind === "outside_area");
    assert.deepEqual(calls, Array(3).fill("https://routes.googleapis.com/directions/v2:computeRoutes"));
    await assert.rejects(requestWorkflowQuote(destination, (async () => denied()) as typeof fetch), e => e instanceof DeliveryMileageError && e.kind === "config");
  } finally {
    for (const key of ["NODE_ENV","DELIVERY_TEST_MODE","DELIVERY_TEST_MAPS","GOOGLE_MAPS_API_KEY"]) {
      if (old[key] === undefined) delete (process.env as Record<string,string|undefined>)[key]; else process.env[key] = old[key];
    }
  }
});
