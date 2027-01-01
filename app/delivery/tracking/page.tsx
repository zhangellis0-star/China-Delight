import Link from "next/link";
import { DeliveryTrackingPreview } from "@/components/delivery/delivery-tracking-preview";
import { getUberDirectTestConfig } from "@/lib/uber-direct";
import { getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";

export const dynamic = "force-dynamic";
export default function DeliveryTrackingPage() {
  const enabled = Boolean(getUberDirectTestConfig()) && getDeliveryWorkflowMode() !== "mock";
  return (
    <section className="mx-auto max-w-2xl px-4 py-7 sm:px-6 sm:py-10">
      <Link href="/delivery" className="focus-ring text-sm font-bold text-china-red underline">Back to delivery checkout</Link>
      <h1 className="mt-3 text-3xl font-black sm:text-4xl">Delivery tracking</h1>
      {enabled ? <>
        <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">Sandbox tracking test. A configured Uber test delivery is independent of your current cart. This page does not book or dispatch a driver.</p>
        <DeliveryTrackingPreview />
      </> : <p className="mt-4 rounded-md border border-stone-200 bg-white p-4">Delivery tracking is not available yet.</p>}
    </section>
  );
}
