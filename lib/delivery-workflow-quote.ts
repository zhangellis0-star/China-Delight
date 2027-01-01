import { getDeliveryWorkflowMode, usesGoogleDeliveryMaps } from "@/lib/delivery-workflow-mode";
import { customerDeliveryFeeCents, METERS_PER_MILE } from "@/lib/delivery-pricing";
import { DeliveryMileageError, getCustomerDeliveryQuote, requestDrivingDistance } from "@/lib/delivery-quote";
import type { CustomerDeliveryQuote } from "@/lib/delivery-quote";
import { getUberDirectTestConfig } from "@/lib/uber-direct";
import type { DeliveryAddress } from "@/lib/uber-direct";

export function makeMockDeliveryQuote(miles: number, now = Date.now()): CustomerDeliveryQuote {
  return makeMockQuoteFromMeters(miles * METERS_PER_MILE, now);
}

function makeMockQuoteFromMeters(distanceMeters: number, now = Date.now()): CustomerDeliveryQuote {
  const fee = customerDeliveryFeeCents(distanceMeters);
  if (fee === null) throw new DeliveryMileageError("outside_area");
  const durationMinutes = 35;
  return {
    customerFeeCents: fee, distanceMeters, durationMinutes,
    estimatedArrivalAt: new Date(now + durationMinutes * 60_000).toISOString(),
    expiresAt: new Date(now + 15 * 60_000).toISOString()
  };
}

export async function requestWorkflowQuote(address: DeliveryAddress, fetcher: typeof fetch = fetch): Promise<CustomerDeliveryQuote> {
  const mode = getDeliveryWorkflowMode();
  if (mode === "mock") {
    if (usesGoogleDeliveryMaps()) {
      // Fail closed on permission or route errors, rather than silently
      // substituting a fake distance for the customer's actual fee.
      const distance = await requestDrivingDistance(process.env.GOOGLE_MAPS_API_KEY, address, fetcher);
      return makeMockQuoteFromMeters(distance);
    }
    return makeMockDeliveryQuote(Number(process.env.DELIVERY_TEST_DISTANCE_MILES ?? "3"));
  }
  const config = getUberDirectTestConfig();
  if (!mode || !config) throw new DeliveryMileageError("config");
  return getCustomerDeliveryQuote(config, address, process.env.GOOGLE_MAPS_API_KEY, fetcher);
}
