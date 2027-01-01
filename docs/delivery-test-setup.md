# China Delight — local delivery workflow

**Never deploy this sandbox as live ordering.** Production gates disable all
delivery test orders, payment simulations and dispatch endpoints. Automatic Vercel deployments are disabled for the `uber-direct-integration` branch in `vercel.json`. No production
Supabase records, pickup checkout, Google Sheets, Telegram, email or printer
services are written by the test workflow. Honor POS / real online payment
credentials and an approved payment specification are still required for launch.

## Offline end-to-end test (no Google or Uber required)

In `.env.local` add these **local-only** variables:

```env
DELIVERY_TEST_MODE=mock
DELIVERY_TEST_DISTANCE_MILES=3
DELIVERY_TEST_ADMIN_PASSWORD=choose_your_own_long_test_password
```

Choose a private password of at least 12 characters (not your production
password). Run `npm run dev -- --hostname 127.0.0.1`.

1. Add $25+ of food to your cart. Select Delivery. Use sample contact/address
   details. Check availability, choose tip and review.
2. Click **Simulate payment**. No card fields or processor calls. The server
   reprices the menu, verifies the minimum and quote, compares the reviewed
   total, stores a test order locally and opens its private tracking link.
3. In a new tab open `http://localhost:3000/delivery/manage` and sign in.
   Accept the test-paid order with a prep time, then request a mock driver.
4. Advance driver status in the queue through pickup, en route, delivered.
   The customer tracking page refreshes automatically. Print the **TEST —
   DO NOT PREPARE** ticket via the browser if desired. Rejecting a new/accepted
   order records a simulated refund. No real refunds or notifications occur.
5. Change DELIVERY_TEST_DISTANCE_MILES to 6 or 10 and restart to test the
   $8.99 band and the 9-mile cutoff. Distances and ETA in mock mode are
   simulated, not calculated from the entered address.

Test data persists in the ignored local file `.tools/delivery-test-orders.json`.
Use only fictitious data. To clear, stop the local server and delete that file.
The local store is not a production database; do not commit it.

## Real maps with simulated payment and drivers (recommended map test)

The normal offline mode skips Places and Routes. To test actual address
autocomplete, address components and driving distance without using Uber,
first verify the Google key:

```bash
npm run check:maps
```

This checks both API services with a public sample address and never prints the
key, upstream error message or account metadata. It may count toward the API's
usage quota. If the result is HTTP 403 / ACCESS_DENIED, check **Billing → Your
projects** in Google Cloud; billing must be active and linked to the exact
project that owns a standard Maps key, not merely active on another account.
Also confirm **Places API (New)** and **Routes API** are enabled and allowed.

For no-cost prototyping, Google offers an official
[Maps Demo Key](https://developers.google.com/maps/demo-key) with limited daily
requests to supported APIs, including Places and Compute Routes. This key is
not suitable for production. Replace the value of GOOGLE_MAPS_API_KEY privately
in .env.local with the demo key or a correctly configured ordinary key. Never
commit credentials.

Once the check passes, set:

```env
DELIVERY_TEST_MODE=mock
DELIVERY_TEST_MAPS=google
```

Restart the local server and type an address in Delivery checkout; select a
suggestion, then check delivery availability. The selected address and calculated
driving mileage are real, with the existing $25 minimum, $5.99/$8.99 fees and
9-mile limit. Arrival time, driver and payment are still simulated. If Google
rejects a route, the checkout does not guess mileage or silently use the offline
distance. To return to completely offline testing, remove DELIVERY_TEST_MAPS or
set it to `offline`. Keep all Google/Uber credentials server-only.

## Real provider sandbox integration test (optional)

Fix Google permissions first: the same Google Cloud project owning
`GOOGLE_MAPS_API_KEY` must have active billing and both **Places API (New)**
and **Routes API** enabled/allowed for the server key. Application restrictions
must permit your server's egress IP. A 403 from Google is an account/key
configuration problem; mock mode avoids those requests without guessing distance
in production. Do not share keys.

Use only Uber Direct credentials copied from the dashboard's **Test mode**.
Keep UBER_ENVIRONMENT=test. Set DELIVERY_TEST_MODE=uber. Real mileage and quote
checks resume; payment is still simulated. Leave
UBER_SANDBOX_DISPATCH_ENABLED unset until you personally verify the credentials
are sandbox credentials. When ready, set UBER_SANDBOX_DISPATCH_ENABLED=true and
restart. Accept a test-paid order, choose prep time and explicitly request the
Uber test driver. The request uses Robo Courier, a fresh quote, an idempotency
key, a fixed sample phone/name and never the checkout contact phone/email.
Provider responses marked live are rejected. An unconfirmed dispatch is locked
for dashboard reconciliation; never retry it blindly. This code does not verify
the credential environment independently before a provider write; do NOT copy
production Uber credentials into this configuration.

The order-specific customer tracking link uses the stored sandbox job ID and
Uber's own tracking URL. The independent read-only `/delivery/tracking` tool
still supports UBER_TEST_DELIVERY_ID for an existing sandbox job outside the cart.
Neither requires a live order.

## Before a future production launch

Integrate the approved merchant payment processor using a signed, verified
payment webhook and durable idempotent database records; establish final
tax/fee/discount rules; authorize admin actions and customer tracking per order;
use the production account and signed delivery status webhooks only after
approval; integrate real printer/email/Telegram notifications, refunds, and
operating hours. Do not expose simulated payment as a real checkout. No
production deployment or API credentials are included here.
