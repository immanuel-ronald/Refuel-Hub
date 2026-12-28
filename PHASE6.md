# Phase 6 · Local pilot rehearsal

Run `npm run rehearse` from the repository root. Use Node 24, installed backend and frontend dependencies, a generated Prisma client, Chrome and PostgreSQL 17 tools. Set PG_BIN to the PostgreSQL bin directory if it is outside PATH and the standard Windows installation. Run as a regular user. The command rebuilds frontend/build and exits on failure.

The runner uses temporary SQLite files and a fresh password-protected PostgreSQL cluster on loopback. It starts from the clean deployment initializer, reruns initialization after checkout, backs up the database, restores to a second database and compares every row in all eight application tables. It starts the application in production mode on loopback against the restore, checks the API, compiled assets, HSTS and secure cookie flags, and reads the authenticated launch report. The temporary cluster shuts down after the check. No live payment credentials, cloud services or real customer records are needed.

## Expected rehearsal ledger

| Measure | Synthetic outcome |
|---|---:|
| Enrolled accounts | 2 |
| Unique paying customers | 1 |
| Customers collecting twice | 1 |
| Bookings including cancellation | 3 |
| Cancelled and restocked | 1 |
| Paid QR pickups | 2 |
| Inventory remaining from 3 | 1 |
| Sales at ₹179 and ₹199 | ₹378 |
| Vendor share | ₹321 |
| Commission rounded per order at 15% | ₹57 |
| Modelled contribution after ₹12 variable and ₹20 fixed | ₹25 |

The drill deliberately gives one account both pickups to test repeat counting. These figures establish accounting behaviour only. The synthetic pickup dates keep the booking window open. The drill advances staff actions immediately and does not measure elapsed service time.

## What the run exercises

- The API rehearsal covers a prospect, vendor application, review, activation, GPS update, inventory, publication, notice revision, fresh acceptance, offline and paused sales, retry, cancellation, two customers racing for one slot, payment recording, pickup code replay, alerts, ratings, complaint resolution, reconciliation and access revocation.
- The Chrome check uses a 375-pixel viewport and simulated camera and location inputs. It covers QR scanning, navigation, alerts, approval, the launch notice and customer pilot reservation. The complete ledger scenario runs through the HTTP API.
- The payment tests simulate Razorpay capture, replay handling and refund. Pilot purchases use pay at pickup. No money moves.
- The shared-network test uses independent cookies on one IP. Authenticated writes are limited to 60 per minute per account. Anonymous writes remain limited to 60 per minute per IP. All clients share the 240 requests per minute and 15 login or registration requests per 15 minutes per IP limits. Stagger signups before the event. Keep one application instance while sessions and limits are in memory.

## Field release decision

Before inviting participants, verify the [pilot checklist](PHASE5.md) and [deployment plan](PHASE4.md). Confirm the provider, verified nutrient information, price, venue, public notices and support contacts. Check non-pilot listings separately. Rehearse on actual phones at the venue, including weak signal, physical handoff, cash receipt and end-of-day settlement. Verify hosted HTTPS redirects, real push delivery, monitoring alerts and managed backup recovery. Run gateway acceptance with authorised test credentials before enabling online payments. Record owners and evidence for unresolved items.

If a safety issue, duplicate charge, stock mismatch or outage occurs, pause bookings in Results, disable affected inventory and review outstanding orders before reopening. Preserve transaction records. A pause leaves existing orders intact. Reconcile payments against receipts and escalate unresolved discrepancies. Do not import the rehearsal data into a live database.
