import type { DeliveryAddress } from "@/lib/uber-direct";
import type { DeliveryContact } from "@/lib/delivery-checkout-preview";
import type { CustomerDeliveryQuote } from "@/lib/delivery-quote";
import type { DeliveryTracking } from "@/lib/delivery-tracking-display";
import type { CartItem } from "@/types";

export type SandboxOrderStatus = "new" | "accepted" | "dispatching" | "dispatched" | "delivered" | "canceled" | "dispatch_unknown";
export const sandboxStatusLabels: Record<SandboxOrderStatus, string> = {
  new: "Waiting for restaurant acceptance", accepted: "Preparing your order", dispatching: "Requesting driver",
  dispatched: "Delivery requested", delivered: "Delivered", canceled: "Canceled", dispatch_unknown: "Delivery request needs review"
};
export type SandboxTotals = { subtotal: number; tax: number; processingFee: number; tip: number; deliveryFee: number; total: number };
export type SandboxDeliveryOrder = {
  id: string; number: string; requestId: string; requestFingerprint: string; trackingToken: string;
  mode: "mock" | "uber"; createdAt: string; updatedAt: string;
  status: SandboxOrderStatus; payment: "test_paid" | "test_refunded";
  contact: DeliveryContact; address: DeliveryAddress; items: CartItem[];
  driverNotes: string; kitchenNotes: string; dropoff: "meet" | "door";
  totals: SandboxTotals; quote: CustomerDeliveryQuote; prepMinutes: number | null;
  readyAt: string | null; tracking: DeliveryTracking | null; uberDeliveryId: string | null;
  providerCostCents: number | null; dispatchError: string | null;
};
export type SandboxAdminOrder = Omit<SandboxDeliveryOrder, "trackingToken" | "requestId" | "requestFingerprint">;
export type SandboxCustomerOrder = Pick<SandboxDeliveryOrder, "id" | "number" | "mode" | "createdAt" | "status" | "payment" | "totals" | "quote" | "readyAt" | "tracking">;
