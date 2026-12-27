# Refuel Hub launch checklist

Current decision — private demo only. Use synthetic records. The Docker build includes the tracked demo seed in backend/db.json. Never populate that file with customer data.

## Before inviting customers

- [x] Remove demo credentials, hash customer passwords and use server-side sessions. Restrict signup to customers.
- [x] Enforce API roles, provider and order ownership, request limits and server-side pricing.
- [ ] Provision unique staff credentials, verify session expiry through the HTTPS proxy and test password recovery. Rehearse the upgrade on a disposable copy. Use a reviewed clean seed without demonstration transactions for production.
- [x] Exercise duplicate requests, concurrent purchases of the last unit, rollback, expiry, payment verification and cancellation in isolated test databases.
- [x] Test PostgreSQL migration and backup restoration using synthetic data.
- [ ] Run Razorpay test-mode orders, signed webhooks, late captures and full refunds on HTTPS staging. Check an actual payment against the provider dashboard. Keep subscriptions disabled.
- [x] Add opt-in fleet GPS, timed fallback to scheduled stops, order notifications, pickup verification and vendor review.
- [ ] Confirm push, camera and GPS on real phones over HTTPS before the pilot. Publish real menu availability, ingredients, allergens, pickup windows, cancellation terms and a support contact.
- [x] Prepare [Render infrastructure](PHASE4.md), test repeat releases and restore a synthetic PostgreSQL backup locally.
- [ ] Approve the hosting budget before provisioning. Verify container CI and deploy to access-controlled staging with HTTPS, separate secrets and managed PostgreSQL. Confirm cloud recovery points, test rollback and restore, and verify failure alerts reach an operator.
- [ ] Run CI and exercise registration through pickup on mobile devices with a slow connection. Verify a failed request can be retried without duplicate orders. Confirm local food business, privacy and payment obligations before launch.

## Suggested Bengaluru pilot

Start with one run club, one staffed pickup stop and a small menu for four weekend sessions. Track how many visitors order, how many orders are ready on time, pickup wait, waste, repeat buyers and contribution per order after ingredients, packaging, fees and staffing. Compare actual results with the calculator. Review every missed pickup with crew before expanding. Keep pilot results separate from seeded analytics.
