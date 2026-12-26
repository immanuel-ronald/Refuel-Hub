# Field operations

## Setup

Run npm ci in backend and frontend, then npm run db:generate in backend for PostgreSQL. Phase 3 uses the existing account, purchase, provider and ledger storage. No new migration is needed. Use a single backend process. Serve the app and /api from one HTTPS origin. Development testing works on localhost. Do not expose the local Compose stack as a public service.

## Vendor access

1. Create a customer account, sign in and open Pass. Submit a business name, contact phone, registration reference and pickup hub. This application form does not verify documents.
2. An administrator checks the reference, applicant and hub independently. In Vendor applications, approve or decline the request. Approval creates a separate offline provider. Assign products in Menu & Availability before opening service. Inventory is shared across providers for a given product.
3. The applicant returns to Pass and selects Enter vendor console. This replaces the current session. Sign out and log in again to return to the customer account. Administrator revocation takes the provider offline and denies further requests from its staff session. Review outstanding orders before revoking access.
4. The original environment-configured vendor can still use the assigned provider. Its access is managed through environment credentials.

## GPS

Use Share live GPS in the vendor order screen or the admin fleet page. Get consent from the device holder. Anyone using the public map can see the exact coordinates while sharing. Use a work device at the service location. Keep the page open. GPS requests run every 15 seconds and the customer pickup map refreshes every 10 seconds. The service rejects readings older than 60 seconds or with accuracy worse than 250 metres. Readings are kept only in process memory, without a historical trail. Stop sharing before leaving. After 90 seconds without a valid fix the service falls back to the scheduled stop. Browsers may pause location access while backgrounded or locked. Weather and cold-chain values are not live sensors.

## Collection

- Customers see order updates in Alerts and Orders. Mark a paid online order preparing and then ready. For payment at collection, record receipt of the money before completing pickup.
- A ready customer order offers Show pickup QR. Only the account holder can issue it. The 12-character code is valid for five minutes. Requesting a new one replaces the old one. Avoid screenshots and never send the code to a customer in a message.
- Staff open Verify pickup on the corresponding paid order. Scan the QR or type the code. Confirm the items and customer before completing pickup. Scanning is local to the browser. Images are not uploaded. Reuse and cross-provider pickup are rejected. Staff-created walk-up orders without a customer account retain manual completion.

## Notifications

The signed-in inbox refreshes every 15 seconds. It shows the latest 50 order and payment events. Optional background Web Push requires a supported browser, HTTPS and all three VAPID variables in backend/.env.local or the runtime environment. Generate a project-specific key pair once in a private terminal in backend using the following command.

```sh
node -e "console.log(require('web-push').generateVAPIDKeys())"
```

Set VAPID_CONTACT to a monitored mailto: address and set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to the respective values. Protect the private key. Restart the API, then open Alerts and opt in on the device. The service supports registered endpoints at the configured Google, Mozilla, Apple and Windows push hosts. Unsupported hosts fall back to the in-app inbox. Delivery is best effort. Only unread events created after subscription and within the previous hour are offered to the push service. Signing out attempts to unsubscribe the browser. Disable alerts explicitly before handing a shared device to another person.

## Verification

Run npm run test:backend and npm run build:frontend from the root. With Chrome installed, run npm --prefix backend run test:mobile for an isolated local browser check with synthetic data and emulated devices. Never use a real customer database for tests. Before a pilot, check the deployed HTTPS site on actual staff and customer devices, including location and camera denial, low connectivity, background push delivery, manual code entry, duplicate scans and revoked credentials.
