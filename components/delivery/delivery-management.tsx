"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardList, Printer, RefreshCw, Truck } from "lucide-react";
import { formatPrice } from "@/lib/pricing";
import { customizationText } from "@/lib/order-display";
import { deliveryStatusLabels } from "@/lib/delivery-tracking-display";
import { sandboxStatusLabels } from "@/lib/delivery-sandbox-types";
import type { SandboxAdminOrder } from "@/lib/delivery-sandbox-types";
const dollars = (cents: number) => formatPrice(cents / 100);
const time = (value: string) => new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const button = "focus-ring min-h-11 rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-black disabled:opacity-50";
const primary = "focus-ring min-h-11 rounded-md bg-china-red px-4 py-2 text-sm font-black text-white disabled:opacity-50";
export function DeliveryManagement() {
  const [orders, setOrders] = useState<SandboxAdminOrder[]>([]);
  const [auth, setAuth] = useState<boolean | null>(null);
  const [mode, setMode] = useState("");
  const [uberEnabled, setUberEnabled] = useState(false);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [prep, setPrep] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<"active" | "all">("active");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/delivery/manage", { cache: "no-store" });
      const data = await response.json();
      if (response.status === 401) { setAuth(false); return; }
      if (!response.ok) { setError(data.error || "Could not load test orders."); return; }
      setAuth(true); setOrders(data.orders); setMode(data.mode); setUberEnabled(data.uberDispatchEnabled);
    } catch { setError("Could not connect to the local test server."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!auth) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 10000);
    return () => window.clearInterval(timer);
  }, [auth, load]);
  async function login(event: React.FormEvent) {
    event.preventDefault(); setLoading(true); setError("");
    try {
      const response = await fetch("/api/delivery/manage/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setPassword(""); await load();
    } catch (error) { setError(error instanceof Error ? error.message : "Login failed."); }
    finally { setLoading(false); }
  }
  async function action(order: SandboxAdminOrder, name: string) {
    if (working) return;
    if (name === "dispatch" && order.mode === "uber" && !window.confirm("Request a Robo Courier delivery using your confirmed Uber TEST credentials? No production credentials may be used.")) return;
    if (name === "reject" && !window.confirm("Reject this local test order and mark the simulated payment refunded?")) return;
    setWorking(order.id); setError("");
    try {
      const response = await fetch("/api/delivery/manage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: order.id, action: name, prepMinutes: prep[order.id] ?? 20 }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      await load();
    } catch (error) { setError(error instanceof Error ? error.message : "Action failed."); await load(); }
    finally { setWorking(null); }
  }

  const active = orders.filter(order => !["delivered", "canceled"].includes(order.status));
  const shown = filter === "active" ? active : orders;
  return (
    <div className="mt-5 grid gap-4">
      <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm font-bold text-amber-900">Local test queue only. Simulated payments, no production orders, kitchen notifications or printer dispatch. {mode === "mock" ? "Offline mock driver progress." : "Uber requests require explicit sandbox permission."}</p>
      {error && <p role="alert" className="rounded-md bg-red-50 p-3 font-bold text-china-red">{error}</p>}
      {auth === null ? <p>Checking session...</p> : !auth ? (
        <form onSubmit={login} className="grid max-w-md gap-3 rounded-lg border border-stone-200 bg-white p-5">
          <h2 className="text-xl font-black">Test admin sign in</h2>
          <label className="grid gap-1 text-sm font-bold">Test admin password<input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="focus-ring h-12 rounded-md border border-stone-300 px-3" /></label>
          <button disabled={loading} className={primary}>{loading ? "Signing in..." : "Sign in"}</button>
          <p className="text-xs text-stone-600">Use DELIVERY_TEST_ADMIN_PASSWORD from your local environment, not the production password.</p>
        </form>
      ) : <>
        <div className="grid gap-3 sm:grid-cols-3">
          {[["New test orders", orders.filter(o => o.status === "new").length], ["Active deliveries", active.length], ["Delivered", orders.filter(o => o.status === "delivered").length]].map(([label, count]) => (
            <div key={label} className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm"><p className="text-sm font-bold text-stone-600">{label}</p><p className="mt-1 text-3xl font-black">{count}</p></div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-xl font-black"><ClipboardList className="h-5 w-5 text-china-red" /> Delivery orders</h2>
          <div className="flex gap-2"><select value={filter} onChange={e => setFilter(e.target.value as "active" | "all")} className={button}><option value="active">Active</option><option value="all">All orders</option></select><button className={button} onClick={load}><RefreshCw className="h-4 w-4 inline" /> Refresh</button></div>
        </div>
        {!shown.length && <p className="rounded-lg border bg-white p-5 text-stone-600">No {filter === "active" ? "active " : ""}test delivery orders yet.</p>}
        {shown.map(order => {
          const disabled = working !== null || order.mode !== mode;
          const canDispatch = order.mode === "mock" || uberEnabled;
          return (
            <article key={order.id} className="grid gap-4 rounded-lg border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap justify-between gap-3 border-b border-stone-200 pb-3">
                <div><p className="text-xs font-black text-china-red">DELIVERY · {order.mode === "mock" ? "MOCK" : "UBER TEST"}</p><h3 className="text-xl font-black">{order.number}</h3><p className="text-sm text-stone-600">{time(order.createdAt)} · {sandboxStatusLabels[order.status]}</p></div>
                <div className="text-right"><span className={`rounded-md px-2 py-1 text-xs font-black ${order.payment === "test_paid" ? "bg-green-100 text-green-800" : "bg-stone-100 text-stone-700"}`}>{order.payment === "test_paid" ? "SIMULATED PAID" : "SIMULATED REFUND"}</span><p className="mt-2 text-xl font-black">{dollars(order.totals.total)}</p></div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid gap-2 text-sm">
                  <p className="font-black">Contact & address</p>
                  <p className="break-words">{order.contact.name} · {order.contact.phone}<br />{order.contact.email}</p>
                  <p>{order.address.street} {order.address.unit}<br />{order.address.city}, CT {order.address.zip}</p>
                  <p><strong>Drop-off:</strong> {order.dropoff === "door" ? "Leave at door" : "Meet at door"}</p>
                  {order.driverNotes && <p className="break-words"><strong>Driver:</strong> {order.driverNotes}</p>}
                  {order.kitchenNotes && <p className="break-words"><strong>Kitchen:</strong> {order.kitchenNotes}</p>}
                  {order.readyAt && <p><strong>Ready:</strong> {time(order.readyAt)}</p>}
                </div>
                <div className="grid gap-2 text-sm">
                  <p className="font-black">Order items</p>
                  {order.items.map(item => <div key={item.cartId} className="flex justify-between gap-3"><span>{item.quantity} × {item.name}<span className="block text-xs text-stone-600">{customizationText(item.customization)}</span></span><span className="shrink-0">{formatPrice(item.quantity * item.unitPrice)}</span></div>)}
                  <div className="grid gap-1 border-t border-stone-200 pt-2">
                    <div className="flex justify-between"><span>Customer delivery fee</span><strong>{dollars(order.totals.deliveryFee)}</strong></div>
                    <div className="flex justify-between"><span>Driver tip</span><strong>{dollars(order.totals.tip)}</strong></div>
                    {order.providerCostCents !== null && <div className="flex justify-between"><span>Uber sandbox cost (incl. tip)</span><strong>{dollars(order.providerCostCents)}</strong></div>}
                    {order.tracking && <p className="mt-1 font-bold"><Truck className="inline h-4 w-4 text-china-red" /> {deliveryStatusLabels[order.tracking.status]}</p>}
                  </div>
                </div>
              </div>
              {order.dispatchError && <p className="rounded bg-amber-50 p-3 text-sm font-bold text-amber-900">{order.dispatchError}</p>}
              <div className="flex flex-wrap items-center gap-2 border-t border-stone-200 pt-3">
                {order.status === "new" && <><label className="flex items-center gap-2 text-sm font-bold">Prep time <select className={button} value={prep[order.id] ?? 20} onChange={e => setPrep(old => ({ ...old, [order.id]: Number(e.target.value) }))}>{[5,10,15,20,25,30,40,45,60,90,120].map(n => <option key={n} value={n}>{n} min</option>)}</select></label><button className={primary} disabled={disabled} onClick={() => action(order, "accept")}>Accept test order</button></>}
                {order.status === "accepted" && <button className={primary} disabled={disabled || !canDispatch} onClick={() => action(order, "dispatch")}>Request {order.mode === "mock" ? "mock" : "Uber test"} driver</button>}
                {["new", "accepted"].includes(order.status) && <button className={button} disabled={disabled} onClick={() => action(order, "reject")}>Reject / test refund</button>}
                {order.status === "dispatched" && <button className={primary} disabled={disabled} onClick={() => action(order, order.mode === "mock" ? "advance_mock" : "refresh")}>{order.mode === "mock" ? "Advance mock driver status" : "Refresh Uber status"}</button>}
                {order.status === "accepted" && !canDispatch && <p className="text-xs text-stone-600">Uber sandbox writes are disabled.</p>}
                <Link href={`/delivery/manage/ticket/${order.id}`} target="_blank" rel="noreferrer" className={button}><Printer className="inline h-4 w-4" /> Test ticket</Link>
              </div>
            </article>
          );
        })}
      </>}
    </div>
  );
}
