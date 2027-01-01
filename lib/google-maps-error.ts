// Keep Google diagnostics useful without leaking keys, addresses, project IDs,
// IP addresses, or upstream error messages.
export type GoogleMapsFailure = { httpStatus: number; status: string | null; reason: string | null };
const safeCode = (value: unknown): string | null =>
  typeof value === "string" && /^[A-Z][A-Z_0-9]{0,79}$/.test(value) ? value : null;

export async function readGoogleMapsFailure(response: Response): Promise<GoogleMapsFailure> {
  const payload = await response.json().catch(() => null);
  const error = payload && typeof payload === "object" ? payload.error : null;
  const details = Array.isArray(error?.details) ? error.details : [];
  const info = details.find((detail: { "@type"?: unknown; reason?: unknown }) =>
    detail?.["@type"] === "type.googleapis.com/google.rpc.ErrorInfo");
  return { httpStatus: response.status, status: safeCode(error?.status), reason: safeCode(info?.reason) };
}

export function googleMapsFailureHint(failure: GoogleMapsFailure | null): string {
  if (!failure) return "Set GOOGLE_MAPS_API_KEY in .env.local. Restart the local server after changes.";
  switch (failure.reason) {
    case "API_KEY_INVALID":
    case "API_KEY_NOT_FOUND":
    case "API_KEY_EXPIRED":
      return "Use the current key from the correct Google Cloud project or a Maps Demo Key.";
    case "SERVICE_DISABLED":
    case "API_KEY_SERVICE_BLOCKED":
      return "Confirm Places API (New) and Routes API are both enabled in the key's project and allowed by the key's API restrictions.";
    case "BILLING_DISABLED":
    case "BILLING_NOT_ENABLED":
    case "CONSUMER_SUSPENDED":
      return "Check the linked billing account and project status, or use a Maps Demo Key for local testing.";
    case "API_KEY_IP_ADDRESS_BLOCKED":
      return "The server's public egress IP must be authorized by this key.";
    case "API_KEY_HTTP_REFERRER_BLOCKED":
      return "This checkout calls the web services on the server; use a server-compatible key rather than a website-referrer key.";
    case "ACCESS_DENIED":
      return "Google denied access. Verify active billing (unless using a Maps Demo Key), the project owning the key, enabled APIs, and key restrictions.";
  }
  if (failure.httpStatus === 429) return "The API's request quota was reached. Wait or review quotas in Google Cloud.";
  if ([401, 403].includes(failure.httpStatus)) return "Google denied access. Check the API key, project/billing status, enabled APIs and key restrictions.";
  return "Check Google API availability and the request configuration.";
}
