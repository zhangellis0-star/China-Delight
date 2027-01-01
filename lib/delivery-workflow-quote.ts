import { getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import { customerDeliveryFeeCents, METERS_PER_MILE } from "@/lib/delivery-pricing";
import { DeliveryMileageError, getCustomerDeliveryQuote } from "@/lib/delivery-quote";
import type { CustomerDeliveryQuote } from "@/lib/delivery-quote";
import { getUberDirectTestConfig } from "@/lib/uber-direct";
import type { DeliveryAddress } from "@/lib/uber-direct";

export function makeMockDeliveryQuote(miles: number, now = Date.now()): CustomerDeliveryQuote {
  const fee = customerDeliveryFeeCents(miles * METERS_PER_MILE);
  if (fee === null) throw new DeliveryMileageError("outside_area");
  const durationMinutes = 35;
  return {
    customerFeeCents: fee, distanceMeters: miles * METERS_PER_MILE, durationMinutes,
    estimatedArrivalAt: new Date(now + durationMinutes * 60_000).toISOString(),
    expiresAt: new Date(now + 15 * 60_000).toISOString()
  };
}

export async function requestWorkflowQuote(address: DeliveryAddress): Promise<CustomerDeliveryQuote> {
  const mode = getDeliveryWorkflowMode();
  if (mode === "mock") return makeMockDeliveryQuote(Number(process.env.DELIVERY_TEST_DISTANCE_MILES ?? "3"));
  const config = getUberDirectTestConfig();
  if (!mode || !config) throw new DeliveryMileageError("config");
  return getCustomerDeliveryQuote(config, address, process.env.GOOGLE_MAPS_API_KEY);
}
