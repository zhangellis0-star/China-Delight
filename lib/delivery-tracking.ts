import { getUberAccessToken, UberQuoteError } from "@/lib/uber-direct";
import type { UberDirectTestConfig } from "@/lib/uber-direct";

import { deliveryStatusLabels } from "@/lib/delivery-tracking-display";
import type { DeliveryStatus, DeliveryTracking } from "@/lib/delivery-tracking-display";

export function validTestDeliveryId(value: string | undefined): value is string {
  return typeof value === "string" && /^del_[A-Za-z0-9_-]{3,100}$/.test(value);
}
export function safeUberTrackingUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (host !== "uber.com" && !host.endsWith(".uber.com") && host !== "ubereats.com" && !host.endsWith(".ubereats.com")) return null;
    return value; // Preserve Uber's original tracking link.
  } catch { return null; }
}

// This reader cannot create, cancel, update or dispatch any delivery. It
// refuses a live delivery even if a production ID is accidentally entered.
export async function readTestDeliveryTracking(config: UberDirectTestConfig, deliveryId: string, fetcher: typeof fetch = fetch): Promise<DeliveryTracking> {
  if (!validTestDeliveryId(deliveryId)) throw new UberQuoteError("unavailable");
  const token = await getUberAccessToken(config, fetcher);
  let response: Response;
  try {
    response = await fetcher(`https://api.uber.com/v1/customers/${encodeURIComponent(config.customerId)}/deliveries/${encodeURIComponent(deliveryId)}`, {
      method: "GET", headers: { Authorization: `Bearer ${token}` },
      cache: "no-store", signal: AbortSignal.timeout(10000)
    });
  } catch { throw new UberQuoteError("upstream"); }
  if ([401, 403].includes(response.status)) throw new UberQuoteError("auth");
  if (response.status === 429) throw new UberQuoteError("rate_limit");
  if ([400, 404].includes(response.status)) throw new UberQuoteError("unavailable");
  if (!response.ok) throw new UberQuoteError("upstream");
  const raw = await response.json().catch(() => null);
  if (!raw || raw.live_mode !== false || raw.id !== deliveryId || raw.kind !== "delivery") throw new UberQuoteError("unavailable");
  if (typeof raw.status !== "string" || !Object.prototype.hasOwnProperty.call(deliveryStatusLabels, raw.status)) throw new UberQuoteError("upstream");
  const status = raw.status as DeliveryStatus;
  const complete = raw.complete === true || ["delivered", "canceled", "returned"].includes(status);
  return {
    status, complete,
    estimatedArrivalAt: !complete && typeof raw.dropoff_eta === "string" && Number.isFinite(Date.parse(raw.dropoff_eta)) ? raw.dropoff_eta : null,
    trackingUrl: safeUberTrackingUrl(raw.tracking_url)
  };
}
