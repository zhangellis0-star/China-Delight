import { calculateCart } from "@/lib/pricing";
import { customerDeliveryFeeCents } from "@/lib/delivery-pricing";
import type { CustomerDeliveryQuote } from "@/lib/delivery-quote";
import type { CartItem } from "@/types";

export type DeliveryTipChoice = "none" | "18" | "20" | "22" | "custom";
export type DeliveryContact = { name: string; phone: string; email: string };

export function deliveryContactError(contact: DeliveryContact) {
  if (!contact.name.trim()) return "Enter your name.";
  const phone = contact.phone.replace(/[\s()+.-]/g, "");
  if (!/^(?:1)?\d{10}$/.test(phone)) return "Enter a valid US phone number.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())) return "Enter a valid email address.";
  return null;
}

// No tip is selected by default. A custom amount must be a nonnegative
// dollar amount with at most two decimal places.
export function deliveryTipCents(choice: DeliveryTipChoice, custom: string, subtotal: number): number | null {
  if (choice === "none") return 0;
  if (choice === "custom") {
    const value = custom.trim();
    if (!/^(?:\d{1,6}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return null;
    const cents = Math.round(Number(value) * 100);
    return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
  }
  return Math.round(subtotal * Number(choice));
}

export function isCurrentDeliveryQuote(value: unknown, now = Date.now()): value is CustomerDeliveryQuote {
  if (!value || typeof value !== "object") return false;
  const quote = value as CustomerDeliveryQuote;
  const expectedFee = customerDeliveryFeeCents(quote.distanceMeters);
  return expectedFee !== null && quote.customerFeeCents === expectedFee &&
    Number.isFinite(quote.durationMinutes) && quote.durationMinutes >= 0 &&
    typeof quote.expiresAt === "string" && Date.parse(quote.expiresAt) > now;
}

// Preview only: use the site's existing merchandise tax and fee calculation,
// round each displayed line to cents, and add the quoted flat fee and tip.
// Final taxes, payment fees and promotions will need server-side verification.
export function deliveryPreviewTotals(items: CartItem[], tipCents: number, feeCents: number | null) {
  const cart = calculateCart(items);
  const subtotal = Math.round(cart.subtotal * 100);
  const tax = Math.round(cart.tax * 100);
  const processingFee = Math.round(cart.processingFee * 100);
  return {
    subtotal, tax, processingFee, tip: tipCents, deliveryFee: feeCents,
    total: feeCents === null ? null : subtotal + tax + processingFee + tipCents + feeCents
  };
}
