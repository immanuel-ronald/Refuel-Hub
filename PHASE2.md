# PostgreSQL and Razorpay operations

## Database setup

Use Node 22.13 or newer, PostgreSQL 17, and the matching PostgreSQL client tools. Keep credentials outside Git and frontend builds. Set DATABASE_URL to a direct PostgreSQL connection URI in backend/.env.local or inject it at runtime. Use verified TLS for network databases. Run migrations with a migration account and serve with a restricted application account. Production startup requires PostgreSQL, an exact HTTPS APP_ORIGIN and administrator credentials. SQLite remains available locally when DATABASE_URL is unset.

From backend run the following commands against a dedicated empty database.

```sh
npm ci
npm run db:generate
npm run db:migrate
npm run db:init -- clean
npm start
```

Choose one initialization mode. Each refuses a nonempty target.

- **clean** keeps the bundled catalog, routes and provider templates, sets stock to zero, takes providers offline and omits customer and transaction fixtures. Review all templates, prices and locations before enabling providers.
- **demo** loads illustrative data for isolated development only.
- **import** reads a SQLite file in a read-only transaction. Stop writes first, back up the source and run `npm run db:init -- import ./data/refuelhub.db` instead of clean. It preserves source records including any demo orders. Legacy credentials stay disabled. Historical orders without item-level reservations cannot be cancelled automatically. Never infer previous inventory movements.

Compare source and destination counts, inventory, customer ownership, unpaid balances and recorded totals before switching traffic. If verification fails, leave the old application stopped or resume it on the unchanged source before accepting any PostgreSQL writes. Do not switch back after new writes without reconciling them.

Accounts, providers, products, purchases, order lines, payments and ledger events use relational tables. Secondary collections such as feedback and partners use JSONB. A transaction-scoped advisory lock serializes application writes. Reads use repeatable snapshots. The service loads whole selected collections, including order history for checkout. This favors correctness for a small pilot and needs indexed, targeted queries and load testing before high volume. Sessions and rate limits still require a single API process.

## Optional local Docker setup

Set POSTGRES_PASSWORD to a random URL-safe value in the root .env or process environment. These commands create an isolated local PostgreSQL volume and do not import an existing SQLite volume.

```sh
docker compose -f docker-compose.yml -f compose.postgres.yml build
docker compose -f docker-compose.yml -f compose.postgres.yml run --rm backend npm run db:migrate
docker compose -f docker-compose.yml -f compose.postgres.yml run --rm backend npm run db:init -- demo
docker compose -f docker-compose.yml -f compose.postgres.yml up
```

Skip initialization on subsequent starts. This is a loopback development stack. The default compose file alone still runs SQLite.

## One-time checkout

Configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET from the Razorpay test dashboard, plus a distinct RAZORPAY_WEBHOOK_SECRET. Configure automatic capture. Set the dashboard webhook URL to the public HTTPS origin followed by /api/razorpay/webhook. Subscribe to payment.captured, order.paid, refund.processed and refund.failed. Preserve the raw JSON body and Razorpay signature and event ID headers. The browser receives the public key only. Leaving all three credentials unset enables pay at collection alone.

1. Sign in as a customer. Submit POST /api/orders with a fresh UUID in Idempotency-Key, a JSON body such as `{"providerId":"prov-truck-1","items":[{"id":1,"quantity":1}],"fulfillmentMode":"hub_pickup","expectedTotal":49,"online":true}` and the normal session. Reuse the same key and identical JSON on uncertain retries. A changed request with that key returns 409.
2. POST /api/orders/:id/checkout creates or returns the associated Razorpay order. The server computes INR paise. Use the hosted widget and send its response to POST /api/orders/:id/verify. A successful browser callback alone does not release the order for preparation. The API verifies the signature and fetches the payment. Signed webhooks can also confirm capture.
3. Online reservations expire after 15 minutes. A minute worker releases unpaid reservations and separately checks up to ten unresolved gateway orders per cycle until 24 hours after expiry. Late captures on cancelled orders become refund_due. Investigate unresolved payments in the dashboard daily, including failed API calls, payments beyond the polling window, partial refunds and settlement differences.
4. Customers can cancel pending orders in My Orders. Staff can cancel before completion using PATCH /api/orders/:id. Cancellation restores the recorded quantities once. For collected cash, reconcile manually before cancellation. Staff record collection through POST /api/orders/:id/collect. Only paid orders can be completed.
5. For a cancelled captured order, an administrator selects Full refund in Orders. POST /api/orders/:id/refund uses the original transaction amount and a stable refund key. Check refund queries a pending refund. Resolve refund_failed and ambiguous gateway results against the dashboard before any new refund. Refunds are administrator initiated. Recurring subscriptions, partial refunds, payouts and automated bank settlement matching are outside this implementation.

Before enabling RAZORPAY_LIVE=true, verify a successful test checkout, dismissal, failure, callback retry, webhook replay, cancellation and refund through the deployed HTTPS proxy. Use separate live secrets. Live keys require production mode and PostgreSQL. Never paste secrets into chat or commit them.

See [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/), [webhook validation](https://razorpay.com/docs/webhooks/validate-test/) and [normal refunds](https://razorpay.com/docs/api/refunds/create-normal/).

## Backup and recovery

From backend run `npm run db:backup -- /secure/path/new.dump` with a new filename. Set PG_BIN to the PostgreSQL bin directory if the tools are outside PATH. The command uses pg_dump custom format and checks the archive index. Protect the dump as sensitive data. Schedule encrypted off-host backups and point-in-time recovery through the deployment provider. No external backup schedule is configured by this repository.

Restore with `pg_restore --exit-on-error --no-owner --no-acl --dbname=refuel_restore /secure/path/new.dump` into a separate empty database using libpq environment credentials. Compare Purchase, OrderLine, Payment and Ledger counts and reconcile gateway IDs and amounts before switching. Never start a restored copy with live payment keys during a rehearsal.

## Testing

Run `npm test` in backend for isolated SQLite API tests. For PostgreSQL use a disposable migrated demo database and set TEST_DATABASE_URL only for `node --test tests/transactions.test.js`. This suite changes inventory and creates transactions. It mocks gateway traffic, never sends funds, and must never target production.
