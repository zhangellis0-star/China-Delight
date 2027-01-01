# Delivery test checkout

Local development only. Do not submit real customer information. This does not
accept payments or place orders, and does not dispatch a driver.

- Use your Uber Direct **test** credentials with `UBER_ENVIRONMENT=test`.
- Keep `GOOGLE_MAPS_API_KEY` server-only in `.env.local`. Enable both
  **Routes API** and **Places API (New)** in Google Cloud and allow both in
  the key's API restrictions. Google usage and billing apply. Autocomplete is
  optional; manual address entry remains available.
- Start with `npm run dev`. Add at least $25 of food to the cart, before taxes,
  delivery fees or tips, then choose Delivery. Below $25, pickup remains
  available. Delivery costs $5.99 up to 5 road miles and $8.99 over 5 through 9.
  Addresses beyond 9 road miles are ineligible.
- Select an address suggestion or type the complete street, city and ZIP.
  Check availability for the Uber estimate and estimated arrival. Tips are
  optional, calculated separately from the delivery fee.

## Test tracking independently

The delivery checkout does not create an Uber job. If you already have a sandbox
delivery, copy its `del_...` ID from Uber into `.env.local`:

```env
UBER_TEST_DELIVERY_ID=your_existing_test_delivery_id
```

Restart the development server and go to
`http://localhost:3000/delivery/tracking`. This uses a read-only Uber request
and can show the provider's actual status, ETA and tracking link. It rejects live
deliveries and does not expose customer details or allow arbitrary IDs.
It will not show tracking until a test delivery exists. Connecting payment,
persisting paid delivery orders, and associating each real customer with their
own Uber tracking URL are separate prerequisites for a public launch.
