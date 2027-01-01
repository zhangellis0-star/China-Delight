import { NextResponse } from "next/server";
import { sameSandboxOrigin } from "@/lib/delivery-sandbox-http";
import { usesGoogleDeliveryMaps } from "@/lib/delivery-workflow-mode";
import { isPlaceId, isPlaceSession, validPlaceQuery, PlacesError, suggestDeliveryAddresses, resolveDeliveryAddress } from "@/lib/delivery-places";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Server-only key; enabled only with the existing sandbox configuration.
export async function POST(request: Request) {
  if (!usesGoogleDeliveryMaps()) return json({ error: "Address suggestions are disabled." }, 404);
  if (!sameSandboxOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  let input: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 4096) return json({ error: "Address request is too large." }, 413);
    const body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    input = body;
  } catch { return json({ error: "Enter an address." }, 400); }
  if (!isPlaceSession(input.sessionToken)) return json({ error: "Invalid address search." }, 400);
  try {
    const key = process.env.GOOGLE_MAPS_API_KEY;
    if (input.action === "suggest" && validPlaceQuery(input.query)) {
      return json({ suggestions: await suggestDeliveryAddresses(key, input.query, input.sessionToken) });
    }
    if (input.action === "resolve" && isPlaceId(input.placeId)) {
      return json({ address: await resolveDeliveryAddress(key, input.placeId, input.sessionToken) });
    }
    return json({ error: "Invalid address search." }, 400);
  } catch (error) {
    if (error instanceof PlacesError) {
      if (error.kind === "config") {
        console.warn("[delivery/places] Google access denied; run npm run check:maps", error.failure);
        return json({ error: "Address suggestions are temporarily unavailable. Enter your address manually." }, 503);
      }
      if (error.kind === "address") return json({ error: "Choose a complete Connecticut street address, or enter it manually." }, 422);
      if (error.kind === "rate_limit") return json({ error: "Address search limit reached. Enter the address manually." }, 429);
    }
    return json({ error: "Address suggestions are unavailable. Enter your address manually." }, 502);
  }
}
