"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin, Truck } from "lucide-react";
import { formatPrice } from "@/lib/pricing";
import type { DeliveryAddress, DeliveryQuote } from "@/lib/uber-direct";

const initialAddress: DeliveryAddress = { street: "", unit: "", city: "Winsted", state: "CT", zip: "06098" };

function formatExpiry(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function DeliveryQuotePreview() {
  const [address, setAddress] = useState(initialAddress);
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => () => activeRequest.current?.abort(), []);

  function changeAddress(field: "street" | "unit" | "city" | "zip", value: string) {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setAddress((previous) => ({ ...previous, [field]: value }));
    setQuote(null);
    setError("");
    setLoading(false);
  }

  async function getQuote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setQuote(null);
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/delivery/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(address),
        signal: controller.signal
      });
      const data = await response.json();
      if (activeRequest.current !== controller) return;
      if (!response.ok || !data.quote) {
        setError(typeof data.error === "string" ? data.error : "Could not get a delivery quote.");
        return;
      }
      setQuote(data.quote);
    } catch {
      if (!controller.signal.aborted) setError("Could not connect to Uber. Please try again.");
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_340px]">
      <form onSubmit={getQuote} className="grid gap-4 rounded-lg border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-center gap-2 text-xl font-black">
          <MapPin className="h-6 w-6 text-china-red" aria-hidden="true" />
          Delivery address
        </div>
        <p className="rounded-md bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          Local sandbox test only. Use a sample address. No order, payment or real driver will be created.
        </p>
        <label className="grid gap-1 font-bold">
          Street address
          <input required autoComplete="address-line1" maxLength={150} value={address.street} onChange={(event) => changeAddress("street", event.target.value)}
            className="focus-ring h-12 rounded-md border border-stone-300 px-3" placeholder="338 Main St" />
        </label>
        <label className="grid gap-1 font-bold">
          Apartment / unit (optional)
          <input autoComplete="address-line2" maxLength={50} value={address.unit} onChange={(event) => changeAddress("unit", event.target.value)}
            className="focus-ring h-12 rounded-md border border-stone-300 px-3" />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 font-bold">
            City
            <input required autoComplete="address-level2" maxLength={80} value={address.city} onChange={(event) => changeAddress("city", event.target.value)}
              className="focus-ring h-12 min-w-0 rounded-md border border-stone-300 px-3" />
          </label>
          <label className="grid gap-1 font-bold">
            State
            <input readOnly value="CT" autoComplete="address-level1" className="h-12 rounded-md border border-stone-300 bg-stone-50 px-3" />
          </label>
          <label className="grid gap-1 font-bold">
            ZIP code
            <input required autoComplete="postal-code" inputMode="numeric" maxLength={10} pattern="[0-9]{5}(-[0-9]{4})?" value={address.zip} onChange={(event) => changeAddress("zip", event.target.value)}
              className="focus-ring h-12 min-w-0 rounded-md border border-stone-300 px-3" />
          </label>
        </div>
        <button disabled={loading} className="focus-ring min-h-12 rounded-md bg-china-red px-4 font-black text-white disabled:bg-stone-400" type="submit">
          {loading ? "Checking availability..." : "Get test delivery quote"}
        </button>
        {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm font-bold text-china-red">{error}</p>}
      </form>
      <aside aria-live="polite" className="h-fit rounded-lg border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="flex items-center gap-2 text-xl font-black">
          <Truck className="h-6 w-6 text-china-red" aria-hidden="true" /> Delivery estimate
        </h2>
        {quote ? (
          <>
            <p className="mt-3 font-black text-green-700">Delivery available</p>
            <dl className="mt-4 grid gap-3">
              <div className="flex justify-between gap-2">
                <dt>Uber quoted fee</dt><dd className="font-black">{formatPrice(quote.feeCents / 100)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Estimated duration</dt><dd className="font-black">{quote.durationMinutes} min</dd>
              </div>
              {quote.pickupMinutes !== null && <div className="flex justify-between gap-2">
                <dt>Estimated pickup</dt><dd className="font-black">{quote.pickupMinutes} min</dd>
              </div>}
              <div className="flex justify-between gap-2 text-sm text-stone-600">
                <dt>Quote expires</dt><dd>{formatExpiry(quote.expiresAt)}</dd>
              </div>
            </dl>
            <p className="mt-4 border-t border-stone-200 pt-3 text-sm text-stone-600">Sandbox estimate only. This is not the final customer delivery price.</p>
          </>
        ) : <p className="mt-3 text-sm text-stone-600">Enter an address to check availability, estimated cost and duration.</p>}
        <p className="mt-4 text-sm font-bold text-stone-700">Delivery checkout is not enabled. Online payment must be connected before real delivery orders can be accepted.</p>
      </aside>
    </div>
  );
}
