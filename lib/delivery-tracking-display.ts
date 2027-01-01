export const deliveryStatusLabels = {
  pending: "Waiting for a driver", pickup: "Driver heading to restaurant",
  pickup_complete: "Food picked up", dropoff: "On the way to you",
  delivered: "Delivered", canceled: "Canceled", returned: "Returned"
} as const;
export type DeliveryStatus = keyof typeof deliveryStatusLabels;
export type DeliveryTracking = {
  status: DeliveryStatus;
  estimatedArrivalAt: string | null;
  trackingUrl: string | null;
  complete: boolean;
};

