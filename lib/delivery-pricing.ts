// Customer pricing is independent of Uber's wholesale quote.
export const METERS_PER_MILE = 1609.344;
export const LOCAL_DELIVERY_MILES = 5;
export const MAX_DELIVERY_MILES = 9;
export const LOCAL_DELIVERY_FEE_CENTS = 599;
export const EXTENDED_DELIVERY_FEE_CENTS = 899;

// Calculate against the unrounded driving distance. Never infer a tier from
// Uber's quoted fee, estimated time, or a client-supplied distance.
export function customerDeliveryFeeCents(distanceMeters: number): number | null {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0 || distanceMeters > MAX_DELIVERY_MILES * METERS_PER_MILE) return null;
  return distanceMeters <= LOCAL_DELIVERY_MILES * METERS_PER_MILE
    ? LOCAL_DELIVERY_FEE_CENTS
    : EXTENDED_DELIVERY_FEE_CENTS;
}

export function displayDeliveryMiles(distanceMeters: number): string {
  return (distanceMeters / METERS_PER_MILE).toFixed(2);
}
