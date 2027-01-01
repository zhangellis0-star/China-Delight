// Uber Direct credentials are read only by the server. The test workflow is
// disabled in production and the sandbox dispatch write has an extra opt-in.
export type UberDirectTestConfig = {
  clientId: string;
  clientSecret: string;
  customerId: string;
};

export type DeliveryAddress = {
  street: string;
  unit: string;
  city: string;
  state: "CT";
  zip: string;
};

export type DeliveryQuote = {
  feeCents: number;
  durationMinutes: number;
  pickupMinutes: number | null;
  estimatedArrivalAt: string | null;
  expiresAt: string;
};

type Environment = Record<string, string | undefined>;
type Fetcher = typeof fetch;

export function getUberDirectTestConfig(env: Environment = process.env): UberDirectTestConfig | null {
  if (env.NODE_ENV !== "development" || env.UBER_ENVIRONMENT !== "test") return null;
  const clientId = env.UBER_CLIENT_ID?.trim();
  const clientSecret = env.UBER_CLIENT_SECRET?.trim();
  const customerId = env.UBER_CUSTOMER_ID?.trim();
  if (!clientId || !clientSecret || !customerId) return null;
  return { clientId, clientSecret, customerId };
}

const cleanText = (value: unknown, maxLength: number) => {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length <= maxLength && !/[\u0000-\u001f\u007f]/.test(text) ? text : null;
};

export function parseDeliveryAddress(value: unknown): DeliveryAddress | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const street = cleanText(input.street, 150);
  const unit = cleanText(input.unit ?? "", 50);
  const city = cleanText(input.city, 80);
  const zip = cleanText(input.zip, 10);
  if (!street || unit === null || !city || !zip || !/^\d{5}(?:-\d{4})?$/.test(zip)) return null;
  // Keep this test checkout in Connecticut; Uber returns the serviceability result.
  if (input.state !== "CT") return null;
  return { street, unit, city, state: "CT", zip };
}

export function formatUberAddress(address: DeliveryAddress): string {
  return JSON.stringify({
    street_address: address.unit ? [address.street, address.unit] : [address.street],
    city: address.city,
    state: address.state,
    zip_code: address.zip,
    country: "US"
  });
}

export const DELIVERY_PICKUP_ADDRESS: DeliveryAddress = {
  street: "200 New Hartford Rd",
  unit: "",
  city: "Winsted",
  state: "CT",
  zip: "06098"
};

export class UberQuoteError extends Error {
  constructor(public readonly kind: "auth" | "unavailable" | "upstream" | "rate_limit") {
    super(kind);
    this.name = "UberQuoteError";
  }
}

// Each request is bounded; error messages never include Uber's raw response,
// which can contain addresses or other details inappropriate for client logs.
export async function getUberAccessToken(config: UberDirectTestConfig, fetcher: Fetcher = fetch): Promise<string> {
  let authResponse: Response;
  try {
    authResponse = await fetcher("https://auth.uber.com/oauth/v2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: "client_credentials",
        scope: "eats.deliveries"
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    throw new UberQuoteError("upstream");
  }
  if (!authResponse.ok) throw new UberQuoteError("auth");
  const auth: unknown = await authResponse.json().catch(() => null);
  const accessToken = auth && typeof auth === "object" && "access_token" in auth ? auth.access_token : null;
  if (typeof accessToken !== "string" || !accessToken) throw new UberQuoteError("auth");
  return accessToken;
}

export type UberPickupWindow = { pickup_ready_dt: string; pickup_deadline_dt: string };
export async function requestUberQuoteDetails(
  config: UberDirectTestConfig,
  destination: DeliveryAddress,
  fetcher: Fetcher = fetch,
  window?: UberPickupWindow
): Promise<{ quote: DeliveryQuote; quoteId: string | null }> {
  const accessToken = await getUberAccessToken(config, fetcher);
  let quoteResponse: Response;
  try {
    quoteResponse = await fetcher(
      `https://api.uber.com/v1/customers/${encodeURIComponent(config.customerId)}/delivery_quotes`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          pickup_address: formatUberAddress(DELIVERY_PICKUP_ADDRESS),
          dropoff_address: formatUberAddress(destination),
          ...window
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(10000)
      }
    );
  } catch {
    throw new UberQuoteError("upstream");
  }
  if (quoteResponse.status === 429) throw new UberQuoteError("rate_limit");
  if ([400, 404, 422].includes(quoteResponse.status)) throw new UberQuoteError("unavailable");
  if ([401, 403].includes(quoteResponse.status)) throw new UberQuoteError("auth");
  if (!quoteResponse.ok) throw new UberQuoteError("upstream");

  const raw: unknown = await quoteResponse.json().catch(() => null);
  if (!raw || typeof raw !== "object") throw new UberQuoteError("upstream");
  const data = raw as Record<string, unknown>;
  if (
    data.kind !== "delivery_quote" ||
    typeof data.fee !== "number" || !Number.isSafeInteger(data.fee) || data.fee < 0 ||
    typeof data.currency !== "string" || data.currency.toLowerCase() !== "usd" ||
    typeof data.duration !== "number" || !Number.isFinite(data.duration) || data.duration < 0 ||
    typeof data.expires !== "string" || !Number.isFinite(Date.parse(data.expires))
  ) throw new UberQuoteError("upstream");

  return { quoteId: typeof data.id === "string" && /^dqt_[A-Za-z0-9_-]{3,100}$/.test(data.id) ? data.id : null, quote: {
    feeCents: data.fee,
    durationMinutes: data.duration,
    pickupMinutes: typeof data.pickup_duration === "number" && Number.isFinite(data.pickup_duration) && data.pickup_duration >= 0
      ? data.pickup_duration : null,
    // Prefer the provider's end-to-end dropoff ETA. Older/missing data
    // still permits a duration estimate, but no invented timestamp.
    estimatedArrivalAt: typeof data.dropoff_eta === "string" && Number.isFinite(Date.parse(data.dropoff_eta)) ? data.dropoff_eta : null,
    expiresAt: data.expires
  } };
}

export async function requestUberDeliveryQuote(config: UberDirectTestConfig, destination: DeliveryAddress, fetcher: Fetcher = fetch): Promise<DeliveryQuote> {
  return (await requestUberQuoteDetails(config, destination, fetcher)).quote;
}
