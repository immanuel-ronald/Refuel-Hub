# Refuel Hub launch checklist

Current decision — private demo only. Use synthetic records. The Docker build includes the tracked demo seed in backend/db.json. Never populate that file with customer data.

## Before inviting customers

- [x] Remove demo credentials, hash customer passwords and use server-side sessions. Restrict signup to customers.
- [x] Enforce API roles, provider and order ownership, request limits and server-side pricing.
- [ ] Provision unique staff credentials, verify session expiry through the HTTPS proxy and test password recovery. Rehearse the upgrade on a disposable copy. Use a reviewed clean seed without demonstration transactions for production.
- [ ] Test two buyers competing for the last item, duplicate submissions, database failures and cancellation restoring stock exactly once.
- [ ] For a pay-at-pickup pilot, keep simulated payments and subscription checkout disabled. Record collection through an authenticated crew action. For online checkout, verify gateway signatures, amount and currency, deduplicate payment events and rehearse failed payments and refunds.
- [ ] Replace simulated movement with crew-confirmed stops, last update times and a clear stale status. Publish real menu availability, ingredients, allergens, pickup windows, cancellation terms and a support contact.
- [ ] Deploy to access-controlled staging with HTTPS, separate secrets and persistent storage. Keep SQLite on one backend instance. Restore a backup into a fresh environment, restart the service and verify order history. Test rollback, error alerts and logs that omit personal data.
- [ ] Run CI and exercise registration through pickup on mobile devices with a slow connection. Verify a failed request can be retried without duplicate orders. Confirm local food business, privacy and payment obligations before launch.

## Suggested Bengaluru pilot

Start with one run club, one staffed pickup stop and a small menu for four weekend sessions. Track how many visitors order, how many orders are ready on time, pickup wait, waste, repeat buyers and contribution per order after ingredients, packaging, fees and staffing. Compare actual results with the calculator. Review every missed pickup with crew before expanding. Keep pilot results separate from seeded analytics.
