import Link from "next/link";
import { DeliveryQuotePreview } from "@/components/delivery/delivery-quote-preview";
import { getDeliveryWorkflowMode, usesGoogleDeliveryMaps } from "@/lib/delivery-workflow-mode";

export const dynamic = "force-dynamic";

export default function DeliveryPage() {
  const mode = getDeliveryWorkflowMode();
  return (
    <section className="mx-auto max-w-6xl px-4 py-7 sm:px-6 sm:py-10 lg:px-8">
      <Link href="/cart" className="focus-ring text-sm font-bold text-china-red underline">Back to cart</Link>
      <h1 className="mt-3 text-3xl font-black sm:text-4xl">Delivery checkout</h1>
      {mode ? (
        <DeliveryQuotePreview mode={mode} useGoogleMaps={usesGoogleDeliveryMaps()} />
      ) : (
        <div className="mt-6 rounded-lg border border-stone-200 bg-white p-6">
          <p className="font-bold">Online delivery checkout is not available yet.</p>
          <Link href="/cart" className="focus-ring mt-4 inline-flex rounded-md bg-china-red px-4 py-3 font-black text-white">Return to cart for pickup</Link>
        </div>
      )}
    </section>
  );
}
