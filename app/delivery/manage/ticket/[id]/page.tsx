import { cookies } from "next/headers";
import Link from "next/link";
import { canCreateTestOrders, getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import { isSandboxAdmin, SANDBOX_ADMIN_COOKIE } from "@/lib/delivery-sandbox-auth";
import { getSandboxAdminOrder } from "@/lib/delivery-sandbox-orders";
import { customizationText } from "@/lib/order-display";
import { formatPrice } from "@/lib/pricing";
import { TestTicketPrint } from "@/components/delivery/test-ticket-print";
export const dynamic = "force-dynamic";
export default async function TestDeliveryTicket({ params }: { params: { id: string } }) {
  if (!canCreateTestOrders(getDeliveryWorkflowMode()) || !isSandboxAdmin(cookies().get(SANDBOX_ADMIN_COOKIE)?.value)) return <p className="p-5">Sign in to test delivery management first.</p>;
  const order = await getSandboxAdminOrder(params.id).catch(() => null);
  if (!order) return <p className="p-5">Test order not found.</p>;
  return (
    <section className="mx-auto max-w-md px-4 py-7">
      <style>{`@media print { body > * { visibility: hidden; } #test-ticket, #test-ticket * { visibility: visible; } #test-ticket { position: absolute; inset: 0; background: white; color: black; } }`}</style>
      <Link href="/delivery/manage" className="mb-4 block text-sm font-bold text-china-red underline print:hidden">Back to management</Link><TestTicketPrint />
      <div id="test-ticket" className="rounded border border-stone-300 bg-white p-5 text-sm font-mono">
        <p className="border-b border-black pb-2 text-center text-xl font-black">TEST — DO NOT PREPARE</p>
        <p className="mt-2 text-center font-black text-lg">DELIVERY {order.number}</p>
        <p className="text-center font-bold">{order.payment === "test_paid" ? "SIMULATED PAID" : "SIMULATED REFUND"}</p>
        <p className="mt-3">Customer: {order.contact.name}<br />Phone: {order.contact.phone}</p>
        <p>Deliver to: {order.address.street} {order.address.unit}, {order.address.city}, CT {order.address.zip}</p>
        {order.readyAt && <p>Ready: {new Date(order.readyAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>}
        <hr className="my-3 border-black" />
        {order.items.map(item => <div key={item.cartId} className="mb-2"><p className="font-bold">{item.quantity} × {item.name}</p><p>{customizationText(item.customization)}</p></div>)}
        {order.kitchenNotes && <p className="mt-2 font-bold">Kitchen: {order.kitchenNotes}</p>}
        <hr className="my-3 border-black" />
        <p>Drop-off: {order.dropoff === "door" ? "Leave at door" : "Meet at door"}</p>
        {order.driverNotes && <p>Driver: {order.driverNotes}</p>}
        <p className="mt-3 font-bold">Simulated total: {formatPrice(order.totals.total / 100)}</p>
        <p className="mt-4 border-t border-black pt-2 text-center font-black">TEST — NO REAL ORDER</p>
      </div>
    </section>
  );
}
