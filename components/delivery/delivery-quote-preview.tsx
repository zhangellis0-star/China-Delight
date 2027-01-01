"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { DeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, MapPin, Truck, UserRound, WalletCards } from "lucide-react";
import { AddressAutocomplete } from "@/components/delivery/address-autocomplete";
import { useCart } from "@/components/cart/cart-provider";
import { customerFieldLimits } from "@/lib/checkout-limits";
import { deliveryContactError, deliveryPreviewTotals, deliveryTipCents, isCurrentDeliveryQuote } from "@/lib/delivery-checkout-preview";
import type { DeliveryContact, DeliveryTipChoice } from "@/lib/delivery-checkout-preview";
import { customizationText } from "@/lib/order-display";
import { calculateCart, formatPrice } from "@/lib/pricing";
import type { DeliveryAddress } from "@/lib/uber-direct";
import type { CustomerDeliveryQuote } from "@/lib/delivery-quote";
import { displayDeliveryMiles, LOCAL_DELIVERY_FEE_CENTS, LOCAL_DELIVERY_MILES, EXTENDED_DELIVERY_FEE_CENTS, MAX_DELIVERY_MILES, MIN_DELIVERY_SUBTOTAL_CENTS, deliveryMinimumRemainingCents } from "@/lib/delivery-pricing";

const initialAddress: DeliveryAddress = { street: "", unit: "", city: "Winsted", state: "CT", zip: "06098" };
const inputClass = "focus-ring h-12 w-full min-w-0 rounded-md border border-stone-300 bg-white px-3 font-normal";
const sectionClass = "grid gap-4 rounded-lg border border-stone-200 bg-white p-4 shadow-sm sm:p-5";
const dollars = (cents: number) => formatPrice(cents / 100);

function formatExpiry(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function DeliveryQuotePreview({ mode, useGoogleMaps }: { mode: DeliveryWorkflowMode; useGoogleMaps: boolean }) {
  const { items, clearCart } = useCart();
  const router = useRouter();
  const [paying, setPaying] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const paymentLock = useRef(false);
  const requestId = useRef<string | null>(null);
  const [address, setAddress] = useState(initialAddress);
  const [contact, setContact] = useState<DeliveryContact>({ name: "", phone: "", email: "" });
  const [driverNotes, setDriverNotes] = useState("");
  const [orderNotes, setOrderNotes] = useState("");
  const [dropoff, setDropoff] = useState<"meet" | "door">("meet");
  const [tipChoice, setTipChoice] = useState<DeliveryTipChoice>("none");
  const [customTip, setCustomTip] = useState("");
  const [quote, setQuote] = useState<CustomerDeliveryQuote | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const subtotal = calculateCart(items).subtotal;
  const remaining = deliveryMinimumRemainingCents(subtotal);
  const tipCents = deliveryTipCents(tipChoice, customTip, subtotal);
  const validQuote = remaining === 0 && isCurrentDeliveryQuote(quote) ? quote : null;
  const totals = deliveryPreviewTotals(items, tipCents ?? 0, validQuote?.customerFeeCents ?? null);

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    if (!quote) return;
    const expiry = Date.parse(quote.expiresAt);
    const timer = window.setInterval(() => {
      if (Date.now() < expiry) return;
      setQuote(null);
      setReviewed(false);
      setError("Your delivery estimate expired. Please check availability again.");
    }, 1000);
    return () => window.clearInterval(timer);
  }, [quote]);

  // Returning to the page/cart or editing details never submits or saves a test order.
  useEffect(() => {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setLoading(false);
    setQuote(null);
    setReviewed(false);
  }, [items]);

  function clearReview() {
    setReviewed(false);
    setReviewError("");
    setPaymentError("");
    requestId.current = null;
  }

  function changeAddress(field: "street" | "unit" | "city" | "zip", value: string) {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setAddress((previous) => ({ ...previous, [field]: value }));
    setQuote(null);
    setError("");
    setLoading(false);
    clearReview();
  }

  function chooseAddress(next: DeliveryAddress) {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setAddress(next);
    setQuote(null);
    setError("");
    setLoading(false);
    clearReview();
  }

  function changeContact(field: keyof DeliveryContact, value: string) {
    setContact((previous) => ({ ...previous, [field]: value }));
    clearReview();
  }

  async function getQuote() {
    if (remaining > 0) {
      setError(`Add ${dollars(remaining)} more in food to qualify for delivery.`);
      return;
    }
    if (!address.street.trim() || !address.city.trim() || !/^\d{5}(?:-\d{4})?$/.test(address.zip.trim())) {
      setError("Enter a street, city and valid ZIP code.");
      addressRef.current?.focus();
      return;
    }
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setQuote(null);
    clearReview();
    setError("");
    setLoading(true);
    try {
      // Contact information, notes and tips remain in this page. Send only
      // destination and menu choices needed for server-side minimum validation.
      const response = await fetch("/api/delivery/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          address,
          items: items.map((item) => ({
            menuItemId: item.menuItemId, quantity: item.quantity,
            customization: { size: item.customization.size, addOns: item.customization.addOns }
          }))
        }),
        signal: controller.signal
      });
      const data = await response.json();
      if (activeRequest.current !== controller) return;
      if (!response.ok || !isCurrentDeliveryQuote(data.quote)) {
        setError(typeof data.error === "string" ? data.error : "Could not get a current delivery quote. Please try again.");
        return;
      }
      setQuote(data.quote);
    } catch {
      if (!controller.signal.aborted) setError("Could not check delivery. Please try again.");
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setLoading(false);
      }
    }
  }

  function reviewOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!items.length) return;
    if (remaining > 0) { setReviewError(`Add ${dollars(remaining)} more in food to qualify for delivery.`); return; }
    const contactError = deliveryContactError(contact);
    if (contactError) { setReviewError(contactError); return; }
    if (!isCurrentDeliveryQuote(quote)) { setReviewError("Check delivery availability for your address first."); return; }
    if (tipCents === null) { setReviewError("Enter a valid custom tip (up to two decimal places)."); return; }
    setReviewError("");
    setReviewed(true);
    window.requestAnimationFrame(() => {
      reviewRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      reviewRef.current?.focus({ preventScroll: true });
    });
  }

  async function payTestOrder() {
    if (mode === "quote" || paymentLock.current || !reviewed || !validQuote || tipCents === null || totals.total === null) return;
    paymentLock.current = true;
    setPaying(true);
    setPaymentError("");
    requestId.current ??= crypto.randomUUID();
    try {
      const response = await fetch("/api/delivery/orders", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: requestId.current, confirmTestPayment: true,
          address, contact, items, driverNotes, kitchenNotes: orderNotes,
          dropoff, tipCents, expectedTotalCents: totals.total
        })
      });
      const data = await response.json();
      if (!response.ok || !data.order?.id || !data.order?.trackingToken) throw new Error(data.error || "Test payment could not be recorded.");
      router.push(`/delivery/order/${encodeURIComponent(data.order.id)}#${encodeURIComponent(data.order.trackingToken)}`);
      clearCart();
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : "Could not record test payment. Retry the same order.");
      paymentLock.current = false;
      setPaying(false);
    }
  }

  if (!items.length) {
    return (
      <div className="mt-6 rounded-lg border border-stone-200 bg-white p-8 text-center">
        <p className="text-lg font-bold">Your cart is empty.</p>
        <Link href="/order" className="focus-ring mt-5 inline-flex rounded-md bg-china-red px-5 py-3 font-black text-white">Start an order</Link>
      </div>
    );
  }

  // A direct URL cannot bypass the minimum or incur Places/quote requests.
  if (remaining > 0) {
    return (
        <div role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <p className="font-black">Delivery minimum: {dollars(MIN_DELIVERY_SUBTOTAL_CENTS)} in food</p>
          <p className="mt-1 text-sm">Add {dollars(remaining)} more to qualify, before taxes, fees and tips.</p>
          <Link href="/order" className="mt-3 inline-flex rounded-md bg-china-red px-4 py-2 font-bold text-white">Add more food</Link>
          <Link href="/cart" className="ml-3 text-sm font-bold underline">Choose pickup</Link>
        </div>
    );
  }

  return (
    <>
      <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
        {mode === "mock" ? (useGoogleMaps ? "Maps test sandbox — Google verifies addresses and road mileage. Use sample details; payment, arrival time and driver progress are simulated." : "Offline sandbox — use sample details. Mileage, payment and driver progress are simulated. No external delivery requests.") : mode === "uber" ? "Uber sandbox — use sample details. Payment is simulated. Only an explicit admin request can book a Robo Courier test delivery." : "Quote-only sandbox — use sample contact details. No order, payment or driver will be created."}
      </p>
      <form onSubmit={reviewOrder} className="mt-6">
        <fieldset disabled={paying} className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6">
        <div className="grid min-w-0 gap-5">
          <section className={sectionClass}>
            <h2 className="flex items-center gap-2 text-xl font-black"><UserRound className="h-6 w-6 text-china-red" aria-hidden="true" /> Contact information</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1 font-bold">
                Full name
                <input required autoComplete="name" maxLength={customerFieldLimits.name} value={contact.name} onChange={(e) => changeContact("name", e.target.value)} className={inputClass} placeholder="Full name" />
              </label>
              <label className="grid gap-1 font-bold">
                Phone number
                <input required type="tel" autoComplete="tel" maxLength={customerFieldLimits.phone} value={contact.phone} onChange={(e) => changeContact("phone", e.target.value)} className={inputClass} placeholder="(860) 555-0100" />
              </label>
              <label className="grid gap-1 font-bold sm:col-span-2">
                Email
                <input required type="email" autoComplete="email" maxLength={customerFieldLimits.email} value={contact.email} onChange={(e) => changeContact("email", e.target.value)} className={inputClass} placeholder="you@example.com" />
                <span className="text-xs font-normal text-stone-600">For order confirmations and delivery updates when online ordering goes live.</span>
              </label>
            </div>
          </section>

          <section className={sectionClass}>
            <h2 className="flex items-center gap-2 text-xl font-black"><MapPin className="h-6 w-6 text-china-red" aria-hidden="true" /> Delivery address</h2>
            {!useGoogleMaps ? (
              <label className="grid gap-1 font-bold">Street address
                <input ref={addressRef} required autoComplete="off" maxLength={150} value={address.street} onChange={e => changeAddress("street", e.target.value)} className={inputClass} placeholder="Sample street address" />
                <span className="text-xs font-normal text-stone-600">Manual sample address in offline mode. No Google request is made.</span>
              </label>
            ) : <AddressAutocomplete value={address.street} inputRef={addressRef} onChange={(value) => changeAddress("street", value)} onSelect={chooseAddress} />}
            <label className="grid gap-1 font-bold">
              Apartment / unit (optional)
              <input autoComplete="address-line2" maxLength={50} value={address.unit} onChange={(e) => changeAddress("unit", e.target.value)} className={inputClass} />
            </label>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_88px_minmax(0,1fr)]">
              <label className="grid gap-1 font-bold">
                City
                <input required autoComplete="address-level2" maxLength={80} value={address.city} onChange={(e) => changeAddress("city", e.target.value)} className={inputClass} />
              </label>
              <label className="grid gap-1 font-bold">
                State
                <input readOnly value="CT" autoComplete="address-level1" className={`${inputClass} bg-stone-50`} />
              </label>
              <label className="grid gap-1 font-bold">
                ZIP code
                <input required autoComplete="postal-code" inputMode="numeric" maxLength={10} pattern="[0-9]{5}(-[0-9]{4})?" value={address.zip} onChange={(e) => changeAddress("zip", e.target.value)} className={inputClass} />
              </label>
            </div>
            <button disabled={loading || remaining > 0} className="focus-ring min-h-12 rounded-md bg-china-red px-4 font-black text-white disabled:bg-stone-400" type="button" onClick={getQuote}>
              {loading ? "Checking availability..." : validQuote ? "Refresh delivery estimate" : "Check delivery availability"}
            </button>
            {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm font-bold text-china-red">{error}</p>}
            {validQuote && (
              <div role="status" className="grid gap-2 rounded-md border border-green-200 bg-green-50 p-3 text-green-900">
                <p className="flex items-center gap-2 font-black"><CheckCircle2 className="h-5 w-5" aria-hidden="true" /> Delivery available</p>
                <p className="text-lg font-black">{validQuote.estimatedArrivalAt && Number.isFinite(Date.parse(validQuote.estimatedArrivalAt)) ? `Estimated arrival: ${formatExpiry(validQuote.estimatedArrivalAt)}` : `Estimated arrival in ${validQuote.durationMinutes} min`}</p>
                <p className="text-sm">{displayDeliveryMiles(validQuote.distanceMeters)} driving miles · About {validQuote.durationMinutes} min · {dollars(validQuote.customerFeeCents)} fee</p>
                <p className="text-xs">{mode === "mock" ? (useGoogleMaps ? "Road mileage from Google Maps. Arrival time and driver are simulated." : "Simulated mileage and arrival; not a real route or driver quote.") : "Uber's current estimate; actual arrival depends on food preparation and driver availability."}</p>
                <p className="text-xs">Estimate expires at {formatExpiry(validQuote.expiresAt)}.</p>
              </div>
            )}
          </section>

          <section className={sectionClass}>
            <h2 className="flex items-center gap-2 text-xl font-black"><Truck className="h-6 w-6 text-china-red" aria-hidden="true" /> Delivery instructions</h2>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-bold text-stone-700">Drop-off preference</legend>
              {([["meet", "Meet at the door"], ["door", "Leave at the door"]] as const).map(([value, label]) => (
                <label key={value} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-md border p-3 text-sm font-bold ${dropoff === value ? "border-china-red bg-red-50 text-china-red" : "border-stone-300"}`}>
                  <input type="radio" name="dropoff" checked={dropoff === value} onChange={() => { setDropoff(value); clearReview(); }} className="focus-ring h-4 w-4 shrink-0 accent-china-red" />
                  {label}
                </label>
              ))}
            </fieldset>
            <label className="grid gap-1 font-bold">
              Driver notes (optional)
              <textarea maxLength={customerFieldLimits.notes} value={driverNotes} onChange={(e) => { setDriverNotes(e.target.value); clearReview(); }} className="focus-ring min-h-24 rounded-md border border-stone-300 p-3 font-normal" placeholder="Where to park, which entrance to use, or delivery instructions..." />
            </label>
            <label className="grid gap-1 font-bold">
              Kitchen / order notes (optional)
              <textarea maxLength={customerFieldLimits.notes} value={orderNotes} onChange={(e) => { setOrderNotes(e.target.value); clearReview(); }} className="focus-ring min-h-24 rounded-md border border-stone-300 p-3 font-normal" placeholder="Special instructions for the restaurant..." />
            </label>
          </section>

          <section className={sectionClass}>
            <h2 className="text-xl font-black">Optional delivery driver tip</h2>
            <p className="text-sm text-stone-600">No tip is selected by default. The tip is separate from the delivery fee; percentage tips use your food subtotal.</p>
            <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <legend className="sr-only">Tip amount</legend>
              {([["none", "No tip"], ["18", "18%"], ["20", "20%"], ["22", "22%"], ["custom", "Custom"]] as const).map(([value, label]) => (
                <label key={value} className={`flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-md border p-2 text-sm font-black ${tipChoice === value ? "border-china-red bg-red-50 text-china-red" : "border-stone-300"}`}>
                  <input type="radio" name="tip" checked={tipChoice === value} onChange={() => { setTipChoice(value); clearReview(); }} className="focus-ring h-4 w-4 shrink-0 accent-china-red" />
                  <span>{label}{value !== "none" && value !== "custom" && <span className="block text-xs font-normal">{dollars(deliveryTipCents(value, "", subtotal) ?? 0)}</span>}</span>
                </label>
              ))}
            </fieldset>
            {tipChoice === "custom" && (
              <label className="grid gap-1 font-bold">
                Custom tip ($)
                <input type="number" min="0" max="999999.99" step="0.01" required inputMode="decimal" value={customTip} onChange={(e) => { setCustomTip(e.target.value); clearReview(); }} className={inputClass} placeholder="0.00" />
                {tipCents === null && <span className="text-xs text-china-red">Enter a valid nonnegative amount.</span>}
              </label>
            )}
          </section>

          <section className={sectionClass}>
            <h2 className="flex items-center gap-2 text-xl font-black"><WalletCards className="h-6 w-6 text-china-red" aria-hidden="true" /> Payment</h2>
            <p className="rounded-md bg-china-paper p-3 text-sm font-bold text-stone-700">{mode === "quote" ? "Online prepayment required for delivery. Payment is not connected in this preview; no card details are collected." : "Test payment only. Review your order and click Simulate payment. No card number or real charge is collected."}</p>
          </section>
        </div>

        <aside className="grid min-w-0 gap-4 lg:sticky lg:top-24">
          <div className="rounded-lg border border-stone-200 bg-white p-4 shadow-warm sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-black">Order summary</h2>
              <Link href="/cart" className="focus-ring text-sm font-bold text-china-red underline">Edit cart</Link>
            </div>
            <div className="mt-4 max-h-64 space-y-3 overflow-auto border-b border-stone-200 pb-4">
              {items.map((item) => (
                <div key={item.cartId} className="flex justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words">
                    <span className="font-bold">{item.quantity} × {item.name}</span>
                    {customizationText(item.customization) && <span className="block text-xs text-stone-600">{customizationText(item.customization)}</span>}
                  </span>
                  <span className="shrink-0 font-bold">{formatPrice(item.quantity * item.unitPrice)}</span>
                </div>
              ))}
            </div>
            <dl aria-live="polite" className="mt-4 grid gap-3 text-sm">
              <div className="flex justify-between gap-3"><dt>Subtotal</dt><dd>{dollars(totals.subtotal)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Estimated tax</dt><dd>{dollars(totals.tax)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Estimated processing fee</dt><dd>{dollars(totals.processingFee)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Delivery fee</dt><dd className="font-bold">{totals.deliveryFee === null ? "Check address" : dollars(totals.deliveryFee)}</dd></div>
              {validQuote && <div className="flex justify-between gap-3"><dt>Estimated arrival</dt><dd className="font-bold">{validQuote.estimatedArrivalAt && Number.isFinite(Date.parse(validQuote.estimatedArrivalAt)) ? formatExpiry(validQuote.estimatedArrivalAt) : `${validQuote.durationMinutes} min`}</dd></div>}
              <div className="flex justify-between gap-3"><dt>Driver tip</dt><dd>{tipCents === null ? "Enter amount" : dollars(totals.tip)}</dd></div>
              <div className="flex justify-between gap-3 border-t border-stone-200 pt-3 text-xl font-black"><dt>Estimated total</dt><dd>{totals.total === null || tipCents === null ? "—" : dollars(totals.total)}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-stone-600">Preview uses existing merchandise tax and processing rates. Discounts and promotions are not included; final delivery taxes and charges require payment setup.</p>
            <button type="submit" disabled={!validQuote || tipCents === null || loading} className="focus-ring mt-5 min-h-12 w-full rounded-md bg-china-red px-4 py-3 font-black text-white disabled:cursor-not-allowed disabled:bg-stone-400">Review test order</button>
            {reviewError && <p role="alert" className="mt-2 rounded-md bg-red-50 p-3 text-sm font-bold text-china-red">{reviewError}</p>}
          </div>

          <div className="rounded-lg border border-stone-200 bg-white p-4 sm:p-5">
            <h2 className="font-black">Delivery rates</h2>
            <dl className="mt-3 grid gap-2 text-sm">
              <div className="flex justify-between gap-2"><dt>Up to {LOCAL_DELIVERY_MILES} miles</dt><dd className="font-bold">{dollars(LOCAL_DELIVERY_FEE_CENTS)}</dd></div>
              <div className="flex justify-between gap-2"><dt>Over {LOCAL_DELIVERY_MILES}–{MAX_DELIVERY_MILES} miles</dt><dd className="font-bold">{dollars(EXTENDED_DELIVERY_FEE_CENTS)}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-stone-600">Minimum {dollars(MIN_DELIVERY_SUBTOTAL_CENTS)} in food. Maximum {MAX_DELIVERY_MILES} driving miles from the restaurant.</p>
          </div>
          <div className="rounded-lg border border-stone-200 bg-white p-4 sm:p-5">
            <h2 className="font-black">Delivery tracking</h2>
            <p className="mt-2 text-sm text-stone-600">An Uber tracking link becomes available when a delivery is booked. No driver has been requested for this cart.</p>
            {mode === "quote" ? <Link href="/delivery/tracking" className="mt-3 inline-flex text-sm font-bold text-china-red underline">Test Uber tracking</Link> : <Link href="/delivery/manage" className="mt-3 inline-flex text-sm font-bold text-china-red underline">Open test delivery management</Link>}
          </div>
          {reviewed && validQuote && tipCents !== null && (
            <div ref={reviewRef} tabIndex={-1} role="status" className="focus-ring rounded-lg border border-green-200 bg-green-50 p-4 text-green-950 sm:p-5">
              <h2 className="flex items-center gap-2 text-lg font-black"><CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" /> Test order reviewed</h2>
              <dl className="mt-3 grid gap-3 break-words text-sm">
                <div><dt className="font-bold">Contact</dt><dd>{contact.name}<br />{contact.phone}<br />{contact.email}</dd></div>
                <div><dt className="font-bold">Delivery address</dt><dd>{address.street}{address.unit && `, ${address.unit}`}<br />{address.city}, {address.state} {address.zip}</dd></div>
                <div><dt className="font-bold">Drop-off</dt><dd>{dropoff === "door" ? "Leave at the door" : "Meet at the door"}</dd></div>
                {driverNotes.trim() && <div><dt className="font-bold">Driver notes</dt><dd>{driverNotes}</dd></div>}
                {orderNotes.trim() && <div><dt className="font-bold">Kitchen notes</dt><dd>{orderNotes}</dd></div>}
                <div className="flex justify-between gap-2 border-t border-green-200 pt-2 font-black"><dt>Estimated total</dt><dd>{dollars(totals.total!)}</dd></div>
              </dl>
              <p className="mt-3 text-sm font-bold">{mode === "quote" ? "This is a preview only. No order has been placed, and no customer or driver was charged or dispatched." : "Confirm the simulated payment to save your local test order. No real payment or driver request occurs here."}</p>
              {mode !== "quote" && <button type="button" onClick={payTestOrder} disabled={paying} className="focus-ring mt-4 min-h-12 w-full rounded-md bg-china-red px-4 py-3 font-black text-white disabled:opacity-50">{paying ? "Recording test payment..." : `Simulate payment — ${dollars(totals.total!)}`}</button>}
              {paymentError && <p role="alert" className="mt-3 rounded-md bg-red-50 p-3 text-sm font-bold text-china-red">{paymentError}</p>}
            </div>
          )}
        </aside>
        </fieldset>
      </form>
    </>
  );
}
