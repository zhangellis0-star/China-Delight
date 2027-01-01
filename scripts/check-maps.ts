// Local diagnostic: only the user's own Google Maps key is used; no Uber,
// order storage, payment, or production API calls. Only public test addresses.
import { randomUUID } from "node:crypto";
import { suggestDeliveryAddresses, resolveDeliveryAddress, PlacesError } from "@/lib/delivery-places";
import { requestDrivingDistance, DeliveryMileageError } from "@/lib/delivery-quote";
import { googleMapsFailureHint } from "@/lib/google-maps-error";
import { customerDeliveryFeeCents, METERS_PER_MILE } from "@/lib/delivery-pricing";
import type { DeliveryAddress } from "@/lib/uber-direct";

const key = process.env.GOOGLE_MAPS_API_KEY?.trim();
// Winchester Town Hall is a different, public address from the restaurant.
// Avoid a zero-mile route: Google may omit default-valued distanceMeters.
const sample: DeliveryAddress = { street: "338 Main Street", city: "Winsted", state: "CT", zip: "06098", unit: "" };
let failed = false;
function report(label: string, error: unknown) {
  failed = true;
  if (error instanceof PlacesError || error instanceof DeliveryMileageError) {
    console.log(label + ": FAILED (" + error.kind + ")");
    if (error.failure) {
      console.log("  HTTP:", error.failure.httpStatus, "status:", error.failure.status ?? "unknown", "reason:", error.failure.reason ?? "not provided");
      console.log("  " + googleMapsFailureHint(error.failure));
    } else if (error instanceof DeliveryMileageError && error.stage) {
      const hints = {
        transport: "The connection to Routes failed or timed out.",
        response: "Routes returned an invalid or unreadable JSON response.",
        pickup_geocode: "Google could not precisely resolve the restaurant pickup address.",
        destination_geocode: "Google could not precisely resolve the destination address.",
        no_route: "Google returned no driving route.",
        distance: "Google returned a route without a valid distance. Check the origin and destination."
      };
      console.log("  Routes diagnostic:", error.stage, "—", hints[error.stage]);
    } else if (error.kind === "address") {
      console.log("  Google did not return a complete routable address. Check manually or try another sample address.");
    } else {
      console.log("  Check connectivity or the Google key. No raw response or credentials are printed.");
    }
  } else {
    console.log(label + ": FAILED (unexpected error; details withheld)");
  }
}

async function main() {
  if (!key) {
    console.log("GOOGLE_MAPS_API_KEY is missing. Add your key to .env.local; do not post it in chat.");
    process.exitCode = 1;
    return;
  }
  console.log("Google key found. Checking Places API (New) and Routes API with a public sample address.");
  const session = randomUUID();
  try {
    const suggestions = await suggestDeliveryAddresses(key, `${sample.street} ${sample.city} ${sample.state}`, session);
    console.log("Places Autocomplete: OK —", suggestions.length, "suggestion(s)");
    if (suggestions.length) {
      try {
        await resolveDeliveryAddress(key, suggestions[0].id, session);
        console.log("Place Details: OK — full street, city, state and ZIP resolved.");
      } catch (error) { report("Place Details", error); }
    } else {
      failed = true;
      console.log("Place Details: not checked (no suggestions).");
    }
  } catch (error) { report("Places Autocomplete", error); }
  try {
    const distance = await requestDrivingDistance(key, sample);
    const fee = customerDeliveryFeeCents(distance);
    console.log("Routes: OK —", (distance / METERS_PER_MILE).toFixed(2), "driving miles;", fee === null ? "outside delivery area" : "$" + (fee / 100).toFixed(2) + " customer fee");
  } catch (error) { report("Routes", error); }
  if (failed) {
    console.log("One or more Google checks failed. Fix the reported issue before enabling real map mode.");
    process.exitCode = 1;
  } else {
    console.log("SUCCESS: both Google Maps services are responding. For local delivery tests set DELIVERY_TEST_MODE=mock and DELIVERY_TEST_MAPS=google.");
  }
}

void main();
