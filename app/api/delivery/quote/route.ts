import { NextResponse } from "next/server";
import { getUberDirectTestConfig, parseDeliveryAddress, UberQuoteError } from "@/lib/uber-direct";

import { DeliveryMileageError, getCustomerDeliveryQuote } from "@/lib/delivery-quote";
import { MAX_DELIVERY_MILES } from "@/lib/delivery-pricing";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// A client sees no credentials or configuration details.
export async function GET() {
  return json({ enabled: Boolean(getUberDirectTestConfig()) });
}

export async function POST(request: Request) {
  const config = getUberDirectTestConfig();
  if (!config) return json({ error: "Delivery quote testing is disabled." }, 404);

  // Reject cross-origin browser requests to this local-development utility.
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ error: "Invalid request origin." }, 403);
  }
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 8192) return json({ error: "Address is too long." }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ error: "Enter a valid delivery address." }, 400);
  }

  const address = parseDeliveryAddress(body);
  if (!address) return json({ error: "Enter a street, city, and valid Connecticut ZIP code." }, 400);

  try {
    const quote = await getCustomerDeliveryQuote(config, address, process.env.GOOGLE_MAPS_API_KEY);
    return json({ quote });
  } catch (error) {
    if (error instanceof DeliveryMileageError) {
      if (error.kind === "outside_area") return json({ error: `This address is outside our ${MAX_DELIVERY_MILES}-mile driving-distance delivery area. Pickup is available.` }, 422);
      if (error.kind === "address") return json({ error: "We could not find a driving route to this address. Check the address and try again." }, 422);
      if (error.kind === "config") return json({ error: "Local setup: add a valid GOOGLE_MAPS_API_KEY with the Routes API enabled, then restart the server." }, 503);
      if (error.kind === "rate_limit") return json({ error: "Mileage check limit reached. Please try again later." }, 429);
      return json({ error: "We could not verify driving distance. Please try again." }, 502);
    }
    if (error instanceof UberQuoteError) {
      if (error.kind === "unavailable") return json({ error: "Uber could not quote this address. Check the address and try again." }, 422);
      if (error.kind === "rate_limit") return json({ error: "Too many requests. Wait a moment and try again." }, 429);
      if (error.kind === "auth") return json({ error: "Uber test credentials or account access could not be verified." }, 502);
    }
    return json({ error: "Uber is unavailable right now. Please try again." }, 502);
  }
}
