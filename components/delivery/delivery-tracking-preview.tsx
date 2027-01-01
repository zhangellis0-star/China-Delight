"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, RefreshCw, Truck } from "lucide-react";
import { deliveryStatusLabels } from "@/lib/delivery-tracking-display";
import type { DeliveryTracking } from "@/lib/delivery-tracking-display";

const steps = [
  { label: "Waiting for a driver", statuses: ["pending"] },
  { label: "Driver heading to restaurant", statuses: ["pickup"] },
  { label: "Food on the way", statuses: ["pickup_complete", "dropoff"] },
  { label: "Delivered", statuses: ["delivered"] }
];

export function DeliveryTrackingPreview() {
  const [tracking, setTracking] = useState<DeliveryTracking | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const [lastUpdated, setLastUpdated] = useState("");

  async function refresh() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/delivery/tracking", { cache: "no-store", signal: controller.signal });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(data.error || "Could not load tracking.");
      setConfigured(data.configured === true);
      setTracking(data.tracking ?? null);
      setLastUpdated(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof Error ? error.message : "Could not load tracking.");
        setTracking(null);
      }
    } finally {
      if (active.current === controller) { active.current = null; setLoading(false); }
    }
  }
  useEffect(() => { void refresh(); return () => { active.current?.abort(); active.current = null; }; }, []);
  useEffect(() => {
    if (!tracking || tracking.complete) return;
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 30000);
    return () => window.clearInterval(interval);
  }, [tracking]);

  const step = tracking ? steps.findIndex((item) => item.statuses.includes(tracking.status)) : -1;
  return (
    <div className="mt-6 grid gap-4">
      <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-xl font-black"><Truck className="h-6 w-6 text-china-red" aria-hidden="true" /> Delivery status</h2>
          <button type="button" onClick={refresh} disabled={loading} aria-label="Refresh delivery status" className="focus-ring flex min-h-11 items-center gap-2 rounded-md border border-stone-300 px-3 text-sm font-bold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh</button>
        </div>
        {loading && !tracking && <p role="status" className="mt-4 text-sm">Checking tracking...</p>}
        {configured === false && <p className="mt-4 rounded-md bg-china-paper p-3 text-sm">No test delivery has been configured. Set <code>UBER_TEST_DELIVERY_ID</code> to an existing sandbox delivery ID in <code>.env.local</code> and restart the server.</p>}
        {error && <p role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-sm font-bold text-china-red">{error}</p>}
        {tracking && (
          <div className="mt-5 grid gap-4" aria-live="polite">
            <div className="rounded-md border border-stone-200 bg-china-paper p-4">
              <p className="text-sm font-bold text-stone-600">Current status</p>
              <p className="mt-1 text-2xl font-black">{deliveryStatusLabels[tracking.status]}</p>
              {tracking.estimatedArrivalAt && <p className="mt-2 font-bold">Estimated arrival: {new Date(tracking.estimatedArrivalAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>}
            </div>
            {step >= 0 && <ol className="grid gap-3">
              {steps.map((item, i) => (
                <li key={item.label} className={`flex items-center gap-3 text-sm ${i <= step ? "font-bold text-stone-900" : "text-stone-500"}`} aria-current={i === step ? "step" : undefined}>
                  {i < step || tracking.status === "delivered" ? <CheckCircle2 className="h-5 w-5 text-green-700" aria-hidden="true" /> : <span className={`h-5 w-5 rounded-full border-2 ${i === step ? "border-china-red bg-red-50" : "border-stone-300"}`} />}
                  {item.label}
                </li>
              ))}
            </ol>}
            {tracking.trackingUrl && (
              <a href={tracking.trackingUrl} target="_blank" rel="noopener noreferrer" className="focus-ring flex min-h-12 items-center justify-center gap-2 rounded-md bg-china-red px-4 py-3 font-black text-white">Open Uber live tracking <ExternalLink className="h-4 w-4" aria-hidden="true" /></a>
            )}
            <p className="text-xs text-stone-600">Last checked {lastUpdated}. {!tracking.complete && "Refreshes every 30 seconds while this page is visible."}</p>
          </div>
        )}
      </div>
    </div>
  );
}
