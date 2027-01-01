import assert from "node:assert/strict";
import test from "node:test";
import { deliveryContactError, deliveryTipCents, deliveryPreviewTotals, isCurrentDeliveryQuote } from "@/lib/delivery-checkout-preview";
import type { CartItem } from "@/types";
import { calculateCart } from "@/lib/pricing";

const items: CartItem[] = [{ cartId: "1", menuItemId: "1", number: "1", name: "Example", category: "Soup", quantity: 2, unitPrice: 12.49, customization: { size: "order" } }];

test("delivery contact requires name, US phone and email", () => {
  const good = { name: "Sample Customer", phone: "(860) 555-0100", email: "sample@example.com" };
  assert.equal(deliveryContactError(good), null);
  assert.equal(deliveryContactError({ ...good, phone: "+1 860-555-0100" }), null);
  assert.ok(deliveryContactError({ ...good, name: " " }));
  assert.ok(deliveryContactError({ ...good, phone: "12345" }));
  assert.ok(deliveryContactError({ ...good, email: "sample@example" }));
});
test("optional delivery tips are calculated from merchandise subtotal and round to cents", () => {
  assert.equal(deliveryTipCents("none", "", 24.98), 0);
  assert.equal(deliveryTipCents("18", "", 24.98), 450);
  assert.equal(deliveryTipCents("20", "", 24.98), 500);
  assert.equal(deliveryTipCents("22", "", 24.98), 550);
  assert.equal(deliveryTipCents("custom", "3.25", 24.98), 325);
  assert.equal(deliveryTipCents("custom", ".50", 24.98), 50);
  for (const invalid of ["", "-1", "Infinity", "1.234", "1e4", "NaN"]) {
    assert.equal(deliveryTipCents("custom", invalid, 24.98), null);
  }
});
test("delivery totals include only the verified flat fee and optional tip; total is pending without a quote", () => {
  const cart = calculateCart(items);
  const base = [cart.subtotal, cart.tax, cart.processingFee].reduce((sum, value) => sum + Math.round(value * 100), 0);
  assert.equal(deliveryPreviewTotals(items, 325, null).total, null);
  assert.equal(deliveryPreviewTotals(items, 325, 599).total, base + 325 + 599);
  assert.equal(deliveryPreviewTotals(items, 325, 899).total, base + 325 + 899);
});
test("an expired quote or mismatched tier cannot be used in delivery review", () => {
  const now = Date.parse("2027-01-01T10:00:00Z");
  const quote = { distanceMeters: 8000, customerFeeCents: 599, durationMinutes: 25, expiresAt: "2027-01-01T10:05:00Z" };
  assert.equal(isCurrentDeliveryQuote(quote, now), true);
  assert.equal(isCurrentDeliveryQuote(quote, Date.parse(quote.expiresAt)), false);
  assert.equal(isCurrentDeliveryQuote({ ...quote, customerFeeCents: 899 }, now), false);
  assert.equal(isCurrentDeliveryQuote({ ...quote, distanceMeters: 15000 }, now), false);
  assert.equal(isCurrentDeliveryQuote({ ...quote, expiresAt: "invalid" }, now), false);
  assert.equal(isCurrentDeliveryQuote(null, now), false);
});
