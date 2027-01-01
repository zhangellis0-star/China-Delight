import Link from "next/link";
import { canCreateTestOrders, getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import { DeliveryManagement } from "@/components/delivery/delivery-management";
export const dynamic = "force-dynamic";
export default function TestDeliveryManagerPage() {
  const enabled = canCreateTestOrders(getDeliveryWorkflowMode());
  return (
    <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <Link href="/cart" className="text-sm font-bold text-china-red underline">Back to cart</Link>
      <h1 className="mt-3 text-3xl font-black sm:text-4xl">Delivery management</h1>
      {enabled ? <DeliveryManagement /> : <p className="mt-4 rounded-lg border bg-white p-4">Test delivery management is disabled. Set DELIVERY_TEST_MODE=mock locally to try the workflow.</p>}
    </section>
  );
}
