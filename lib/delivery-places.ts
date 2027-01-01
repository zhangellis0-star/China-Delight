import { parseDeliveryAddress } from "@/lib/uber-direct";
import type { DeliveryAddress } from "@/lib/uber-direct";
import { readGoogleMapsFailure } from "@/lib/google-maps-error";
import type { GoogleMapsFailure } from "@/lib/google-maps-error";

export type PlaceSuggestion = { id: string; text: string };
export class PlacesError extends Error {
  constructor(public readonly kind: "config" | "address" | "rate_limit" | "upstream", public readonly failure: GoogleMapsFailure | null = null) { super(kind); }
}
const PLACE_ID = /^[A-Za-z0-9_-]{1,300}$/;
const SESSION = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export function isPlaceId(value: unknown): value is string {
  return typeof value === "string" && PLACE_ID.test(value);
}
export function isPlaceSession(value: unknown): value is string {
  return typeof value === "string" && SESSION.test(value);
}
export function validPlaceQuery(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= 3 && value.length <= 180 && !/[\u0000-\u001f\u007f]/.test(value);
}

async function googlePlacesRequest(key: string | undefined, endpoint: string, init: RequestInit, fields: string, fetcher: typeof fetch) {
  if (!key?.trim()) throw new PlacesError("config");
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      ...init, cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key.trim(), "X-Goog-FieldMask": fields }
    });
  } catch { throw new PlacesError("upstream"); }
  if (!response.ok) {
    const failure = await readGoogleMapsFailure(response);
    if ([401, 403].includes(response.status)) throw new PlacesError("config", failure);
    if (response.status === 429) throw new PlacesError("rate_limit", failure);
    if (response.status === 404) throw new PlacesError("address", failure);
    throw new PlacesError("upstream", failure);
  }
  const value = await response.json().catch(() => null);
  if (!value || typeof value !== "object") throw new PlacesError("upstream");
  return value;
}

export async function suggestDeliveryAddresses(key: string | undefined, query: string, sessionToken: string, fetcher: typeof fetch = fetch): Promise<PlaceSuggestion[]> {
  if (!validPlaceQuery(query) || !isPlaceSession(sessionToken)) throw new PlacesError("address");
  const data = await googlePlacesRequest(key, "https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    body: JSON.stringify({
      input: query.trim(), sessionToken, includedRegionCodes: ["us"], languageCode: "en",
      // Approximate Winsted town center: a search preference, not the
      // service-area boundary. Google Routes verifies actual road mileage.
      locationBias: { circle: { center: { latitude: 41.92, longitude: -73.06 }, radius: 24000 } }
    })
  }, "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text", fetcher);
  type SuggestionEntry = { placePrediction?: { placeId?: unknown; text?: { text?: unknown } } };
  const entries: SuggestionEntry[] = Array.isArray(data.suggestions) ? data.suggestions : [];
  return entries.flatMap((entry) => {
    const p = entry?.placePrediction;
    return isPlaceId(p?.placeId) && typeof p?.text?.text === "string" && p.text.text.length <= 300
      ? [{ id: p.placeId, text: p.text.text }] : [];
  }).slice(0, 5);
}

export function addressFromPlaceComponents(value: unknown): DeliveryAddress | null {
  if (!Array.isArray(value)) return null;
  const find = (kind: string, short = false): string => {
    const component = value.find((entry) => Array.isArray(entry?.types) && entry.types.includes(kind));
    const result = short ? component?.shortText : component?.longText;
    return typeof result === "string" ? result : "";
  };
  const streetNumber = find("street_number");
  const route = find("route");
  if (!streetNumber || !route || find("country", true) !== "US" || find("administrative_area_level_1", true) !== "CT") return null;
  return parseDeliveryAddress({
    street: `${streetNumber} ${route}`,
    unit: find("subpremise"),
    city: find("locality") || find("postal_town") || find("sublocality_level_1") || find("administrative_area_level_3"),
    zip: find("postal_code"), state: "CT"
  });
}

export async function resolveDeliveryAddress(key: string | undefined, id: string, sessionToken: string, fetcher: typeof fetch = fetch): Promise<DeliveryAddress> {
  if (!isPlaceId(id) || !isPlaceSession(sessionToken)) throw new PlacesError("address");
  const url = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`);
  url.searchParams.set("sessionToken", sessionToken);
  const data = await googlePlacesRequest(key, url.toString(), { method: "GET" }, "addressComponents", fetcher);
  const address = addressFromPlaceComponents(data.addressComponents);
  if (!address) throw new PlacesError("address");
  return address;
}
