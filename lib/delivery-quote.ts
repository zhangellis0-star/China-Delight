import { customerDeliveryFeeCents } from "@/lib/delivery-pricing";
import { DELIVERY_PICKUP_ADDRESS, requestUberDeliveryQuote } from "@/lib/uber-direct";
import type { DeliveryAddress, UberDirectTestConfig } from "@/lib/uber-direct";
import { readGoogleMapsFailure } from "@/lib/google-maps-error";
import type { GoogleMapsFailure } from "@/lib/google-maps-error";

export type CustomerDeliveryQuote = {
  customerFeeCents: number;
  distanceMeters: number;
  durationMinutes: number;
  estimatedArrivalAt: string | null;
  expiresAt: string;
};

export type DeliveryMileageStage = "transport" | "response" | "pickup_geocode" | "destination_geocode" | "no_route" | "distance";

export class DeliveryMileageError extends Error {
  constructor(public readonly kind: "config" | "address" | "outside_area" | "upstream" | "rate_limit", public readonly failure: GoogleMapsFailure | null = null, public readonly stage: DeliveryMileageStage | null = null) {
    super(kind);
    this.name = "DeliveryMileageError";
  }
}

const addressForRouting = (address: DeliveryAddress) =>
  `${address.street}, ${address.city}, ${address.state} ${address.zip}, USA`;

type GeocodedWaypoint = { partialMatch?: boolean; geocoderStatus?: { code?: number } };
function failedGeocode(waypoint: GeocodedWaypoint | undefined) {
  return waypoint?.partialMatch === true ||
    (typeof waypoint?.geocoderStatus?.code === "number" && waypoint.geocoderStatus.code !== 0);
}

// Uses actual driving distance, not a radius, on the recommended
// traffic-unaware route so the fee doesn't fluctuate with traffic.
export async function requestDrivingDistance(
  apiKey: string | undefined,
  destination: DeliveryAddress,
  fetcher: typeof fetch = fetch
): Promise<number> {
  const key = apiKey?.trim();
  if (!key) throw new DeliveryMileageError("config");

  let response: Response;
  try {
    response = await fetcher("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "routes.distanceMeters,geocodingResults.origin.partialMatch,geocodingResults.origin.geocoderStatus.code,geocodingResults.destination.partialMatch,geocodingResults.destination.geocoderStatus.code"
      },
      body: JSON.stringify({
        origin: { address: addressForRouting(DELIVERY_PICKUP_ADDRESS) },
        destination: { address: addressForRouting(destination) },
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_UNAWARE",
        computeAlternativeRoutes: false
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    throw new DeliveryMileageError("upstream", null, "transport");
  }
  if (!response.ok) {
    const failure = await readGoogleMapsFailure(response);
    if ([401, 403].includes(response.status)) throw new DeliveryMileageError("config", failure);
    if (response.status === 429) throw new DeliveryMileageError("rate_limit", failure);
    throw new DeliveryMileageError("upstream", failure);
  }
  const data = await response.json().catch(() => null) as {
    routes?: Array<{ distanceMeters?: unknown }>;
    geocodingResults?: { origin?: GeocodedWaypoint; destination?: GeocodedWaypoint };
  } | null;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new DeliveryMileageError("upstream", null, "response");
  if (failedGeocode(data.geocodingResults?.origin)) throw new DeliveryMileageError("upstream", null, "pickup_geocode");
  if (failedGeocode(data.geocodingResults?.destination)) throw new DeliveryMileageError("address", null, "destination_geocode");
  const firstRoute = Array.isArray(data.routes) ? data.routes[0] : undefined;
  if (!firstRoute) throw new DeliveryMileageError("address", null, "no_route");
  const distance = firstRoute.distanceMeters;
  if (typeof distance !== "number" || !Number.isSafeInteger(distance) || distance < 0) {
    // An omitted distance can be a protobuf default of zero, but must not
    // be treated as a verified distance for arbitrary customer addresses.
    throw new DeliveryMileageError("upstream", null, "distance");
  }
  return distance;
}

// Enforce the service area before contacting Uber. Return only the restaurant's
// own customer fee, never the upstream cost or delivery-provider credentials.
export async function getCustomerDeliveryQuote(
  config: UberDirectTestConfig,
  destination: DeliveryAddress,
  mapsKey: string | undefined,
  fetcher: typeof fetch = fetch
): Promise<CustomerDeliveryQuote> {
  const distanceMeters = await requestDrivingDistance(mapsKey, destination, fetcher);
  const customerFeeCents = customerDeliveryFeeCents(distanceMeters);
  if (customerFeeCents === null) throw new DeliveryMileageError("outside_area");

  const uberQuote = await requestUberDeliveryQuote(config, destination, fetcher);
  return {
    customerFeeCents,
    distanceMeters,
    durationMinutes: uberQuote.durationMinutes,
    estimatedArrivalAt: uberQuote.estimatedArrivalAt,
    expiresAt: uberQuote.expiresAt
  };
}
