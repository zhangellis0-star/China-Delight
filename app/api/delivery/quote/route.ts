import { NextResponse } from "next/server";
import { sameSandboxOrigin } from "@/lib/delivery-sandbox-http";
import { parseDeliveryAddress, UberQuoteError } from "@/lib/uber-direct";

import { DeliveryMileageError } from "@/lib/delivery-quote";
import { requestWorkflowQuote } from "@/lib/delivery-workflow-quote";
import { getDeliveryWorkflowMode, usesGoogleDeliveryMaps } from "@/lib/delivery-workflow-mode";
import { MAX_DELIVERY_MILES, deliveryMinimumRemainingCents } from "@/lib/delivery-pricing";
import { priceCheckoutItems } from "@/lib/checkout-items";
import { calculateCart, formatPrice } from "@/lib/pricing";
import type { CartItem } from "@/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const json = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// A client sees no credentials or configuration details.
export async function GET() {
  return json({ enabled: Boolean(getDeliveryWorkflowMode()), mode: getDeliveryWorkflowMode(), googleMaps: usesGoogleDeliveryMaps() });
}

export async function POST(request: Request) {
  const mode = getDeliveryWorkflowMode();
  if (!mode) return json({ error: "Delivery quote testing is disabled." }, 404);

  // Reject cross-origin browser requests to this local-development utility.
  if (!sameSandboxOrigin(request)) {
    return json({ error: "Invalid request origin." }, 403);
  }
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 65536) return json({ error: "Quote request is too large." }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ error: "Enter a valid delivery address." }, 400);
  }

  const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const address = parseDeliveryAddress(input.address);
  if (!address) return json({ error: "Enter a street, city, and valid Connecticut ZIP code." }, 400);

  // Validate the food minimum using the restaurant's menu prices, not a
  // subtotal, unit price, tip or delivery fee supplied by the customer.
  if (!Array.isArray(input.items) || input.items.length === 0) return json({ error: "Add food to your cart before checking delivery." }, 400);
  const priced = priceCheckoutItems(input.items as CartItem[]);
  if (!priced.ok) return json({ error: priced.error }, 400);
  const remaining = deliveryMinimumRemainingCents(calculateCart(priced.items).subtotal);
  if (remaining > 0) return json({ error: `Add ${formatPrice(remaining / 100)} more in food to qualify for delivery.` }, 422);

  try {
    const quote = await requestWorkflowQuote(address);
    return json({ quote, simulated: mode === "mock", distanceSimulated: !usesGoogleDeliveryMaps() });
  } catch (error) {
    if (error instanceof DeliveryMileageError) {
      if (error.kind === "outside_area") return json({ error: `This address is outside our ${MAX_DELIVERY_MILES}-mile driving-distance delivery area. Pickup is available.` }, 422);
      if (error.kind === "address") return json({ error: "We could not find a driving route to this address. Check the address and try again." }, 422);
      if (error.kind === "config") {
        console.warn("[delivery/quote] Google access denied; run npm run check:maps", error.failure);
        return json({ error: "We cannot verify your driving distance right now. Please try again or choose pickup." }, 503);
      }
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
