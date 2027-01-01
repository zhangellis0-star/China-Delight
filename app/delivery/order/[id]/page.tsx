import Link from "next/link";
import { canCreateTestOrders, getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import { SandboxOrderStatusPage } from "@/components/delivery/sandbox-order-status";
export const dynamic = "force-dynamic";
export default function OrderTestPage({ params }: { params: { id: string } }) {
  return (
    <section className="mx-auto max-w-2xl px-4 py-7 sm:px-6">
      <Link href="/order" className="text-sm font-bold text-china-red underline">Menu</Link>
      <h1 className="mt-3 text-3xl font-black">Delivery order status</h1>
      {canCreateTestOrders(getDeliveryWorkflowMode()) ? <SandboxOrderStatusPage id={params.id} /> : <p className="mt-4 rounded-lg border bg-white p-4">Test tracking is disabled.</p>}
    </section>
  );
}
