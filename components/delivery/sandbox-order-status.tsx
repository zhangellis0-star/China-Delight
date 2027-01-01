"use client";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, RefreshCw, Truck } from "lucide-react";
import { deliveryStatusLabels } from "@/lib/delivery-tracking-display";
import { sandboxStatusLabels } from "@/lib/delivery-sandbox-types";
import type { SandboxCustomerOrder } from "@/lib/delivery-sandbox-types";
import { formatPrice } from "@/lib/pricing";
const dollars = (cents: number) => formatPrice(cents / 100);
export function SandboxOrderStatusPage({ id }: { id: string }) {
  const [order, setOrder] = useState<SandboxCustomerOrder | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const token = window.location.hash.slice(1);
      if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Use the private tracking link from checkout.");
      const response = await fetch(`/api/delivery/orders/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setOrder(data.order); setError("");
    } catch (error) { setError(error instanceof Error ? error.message : "Could not check test order."); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!order || ["delivered", "canceled"].includes(order.status)) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, order.mode === "mock" ? 5000 : 30000);
    return () => window.clearInterval(timer);
  }, [order, refresh]);
  return (
    <div className="mt-5 grid gap-4">
      <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm font-bold text-amber-900">Test order only. No money has been charged. Keep this private tracking link for testing.</p>
      {loading && <p>Loading order...</p>}
      {error && <p role="alert" className="rounded-md bg-red-50 p-3 font-bold text-china-red">{error}</p>}
      {order && <>
        <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex justify-between gap-3"><div><p className="text-xs font-bold text-stone-600">{order.mode === "mock" ? "MOCK DELIVERY" : "UBER SANDBOX"}</p><h2 className="text-2xl font-black">{order.number}</h2></div><button aria-label="Refresh" onClick={refresh} className="focus-ring h-10 rounded-md border border-stone-200 px-3"><RefreshCw className="h-5 w-5" /></button></div>
          <p className="mt-4 flex items-center gap-2 text-xl font-black"><Truck className="h-6 w-6 text-china-red" /> {order.tracking ? deliveryStatusLabels[order.tracking.status] : sandboxStatusLabels[order.status]}</p>
          <ol className="mt-5 grid gap-3 text-sm">
            {[
              { text: "Test payment recorded", done: true },
              { text: "Restaurant accepted", done: ["accepted","dispatching","dispatched","delivered"].includes(order.status) },
              { text: "Driver requested", done: ["dispatched","delivered"].includes(order.status) },
              { text: "Delivered", done: order.status === "delivered" }
            ].map(step => <li key={step.text} className={`flex items-center gap-2 ${step.done ? "font-bold" : "text-stone-500"}`}>{step.done ? <CheckCircle2 className="h-5 w-5 text-green-700" /> : <span className="h-5 w-5 rounded-full border-2 border-stone-300" />}{step.text}</li>)}
          </ol>
          {!["canceled","delivered"].includes(order.status) && order.tracking?.estimatedArrivalAt && <p className="mt-4 font-bold">Estimated arrival: {new Date(order.tracking.estimatedArrivalAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>}
          {order.tracking?.trackingUrl && order.mode === "uber" && <a className="focus-ring mt-4 flex min-h-12 items-center justify-center gap-2 rounded-md bg-china-red px-4 py-3 font-black text-white" target="_blank" rel="noreferrer" href={order.tracking.trackingUrl}>Open Uber test tracking <ExternalLink className="h-4 w-4" /></a>}
          {order.status === "canceled" && <p className="mt-3 font-bold text-china-red">{order.payment === "test_refunded" ? "Test order canceled; simulated payment refunded." : "Test delivery canceled. Contact the test manager."}</p>}
          {order.status === "dispatch_unknown" && <p className="mt-3 text-sm font-bold text-amber-800">The test delivery request needs merchant review.</p>}
        </div>
        <div className="rounded-lg border border-stone-200 bg-white p-5">
          <h2 className="font-black text-lg">Test receipt</h2>
          <div className="mt-3 grid gap-2 text-sm">
            {[["Food subtotal", order.totals.subtotal],["Estimated tax", order.totals.tax],["Processing fee", order.totals.processingFee],["Delivery fee", order.totals.deliveryFee],["Driver tip", order.totals.tip]].map(([label, cents]) => <div className="flex justify-between gap-2" key={label}><span>{label}</span><strong>{dollars(Number(cents))}</strong></div>)}
            <div className="flex justify-between border-t pt-3 text-lg font-black"><span>Simulated total</span><span>{dollars(order.totals.total)}</span></div>
          </div>
        </div>
      </>}
    </div>
  );
}
