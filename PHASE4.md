# Render deployment and recovery

**Local preparation only.** Nothing in this guide runs until you publish and activate it. Applying render.yaml provisions paid resources. Review the actual estimate, region and backup retention in Render before approving. No custom domain, third-party storage account or cloud credentials are needed for the local checks.

## Architecture

The root Dockerfile builds React and serves the compiled assets and Express API from the same process. Render terminates HTTPS and proxies to the injected PORT. The web service uses the generated onrender.com origin through RENDER_EXTERNAL_URL. Set APP_ORIGIN only when switching to a verified custom HTTPS origin, without a trailing slash. Use the matching URL for Razorpay and the uptime check. The backend sends HSTS, CSP and no-sniff headers. The HTTP listener is for the trusted proxy only.

The Blueprint selects a single Starter web instance and managed PostgreSQL 17 in Singapore with 5 GB of storage, a 0.1 CPU / 256 MB compute plan, and public database connections blocked. Change region before creation if needed. Use a single API instance while GPS state, sessions and rate limits live in memory. Deployment restarts end sessions and clear shared positions. Review capacity and database query performance before growing traffic.

## Activation after approval

1. Review changes and publish them to the repository only when ready. Require a passing Refuel Hub checks workflow on main. The workflow tests the API, disposable PostgreSQL, backup restoration, two consecutive releases, the production Docker image and local Compose. It uses synthetic data only.
2. In Render create a Blueprint from the repository and main branch using render.yaml. Review the plan before applying. Supply ADMIN_EMAIL and a unique random ADMIN_PASSWORD of 15–128 characters in the dashboard. Keep real credentials out of Git. Review the production service and database names for conflicts. Leave Blueprint auto-sync off until infrastructure changes have a review process.
3. The pre-deploy command runs Prisma migrations, then initializes an empty database under a transaction lock. The initial templates have offline providers and zero stock. Existing inventory, customers and orders are preserved on redeploy. A partial seed fails the release. For existing SQLite records, plan a separate import into an empty migrated database before running the normal release. See [Phase 2](PHASE2.md). Avoid destructive migrations in the same release as application changes.
4. Verify /readyz, the generated HTTPS site, login, sign-out and the order workflow before opening providers. This is an internet-facing service, so restrict access separately for a private staging pilot. Do not attach production payments to a test database. See [field checks](PHASE3.md) for push settings. The generated origin works without DNS changes.
5. Set the GitHub Actions repository variable REFUEL_URL to the exact generated HTTPS origin, with no trailing slash. Manually run RefuelHub uptime and confirm delivery of workflow failure notifications. Review Render notification settings and enable service failure and database capacity alerts for the operator. The default configuration keeps payment and notification secrets outside the Blueprint.

## Deployments and monitoring

Render tracks main with autoDeployTrigger set to checksPass. The first deploy and manual deploys should be reviewed separately. If a check fails, investigate that run before forcing a deployment. Render uses /readyz to check the database initialization marker with a 2.5-second deadline. /livez checks the process independently. A 503 response from /readyz means the process is draining or the database is unavailable or uninitialized. Avoid restarting a database to fix a failed migration.

The external workflow checks the HTTP redirect, HTTPS certificate through normal TLS verification, HSTS, database readiness, API response, HTML and JavaScript bundle every 15 minutes. It skips when REFUEL_URL is unset. GitHub schedules are best effort. Confirm scheduled runs remain enabled and configure notifications in GitHub. Run the same check from the repo with REFUEL_URL set using `node infra/probe.js`.

Production HTTP logs contain a generated request ID, method, route pattern, duration, severity and status. Correlate the X-Request-Id header with Render logs. Avoid adding raw request paths, bodies, credentials, coordinates or webhook payloads. Investigate repeated 5xx responses, slow requests, failed payment syncs and failed notification deliveries. Rotate secrets after accidental exposure.

## Backup policy and recovery drill

The selected paid Render Postgres plan uses [managed continuous backup and point-in-time recovery](https://render.com/docs/postgresql-backups). Confirm the earliest available restore point in the dashboard after provisioning and record the actual retention window. The repository does not schedule an independent off-site copy of customer data. Use [the portable backup instructions](PHASE2.md) from a trusted host with database connectivity if longer retention is needed. Keep database access private.

On an incident, pause checkout and writes. For an application regression, redeploy the previous compatible image or revision. A code rollback does not undo migrations. For data loss, restore to a **new** PostgreSQL instance before the incident time. Inspect orders, payments, ledger entries and inventory, then reconcile Razorpay captures and refunds since that timestamp. Avoid running two live payment workers. Change the web service connection and the Blueprint database reference together to avoid reverting on the next sync. Verify the readiness endpoint, account access and a controlled order before reopening. Retain the prior database until recovery is confirmed. A restore may create another paid instance.

Repeat recovery drills before launch and after schema changes. The automated CI exercise checks that a disposable PostgreSQL archive restores and compares key table totals. It does not verify a cloud restore point or provide a recovery-time guarantee.

## Reference

See the [Render Blueprint specification](https://render.com/docs/blueprint-spec), [health checks](https://render.com/docs/health-checks), [environment variables](https://render.com/docs/environment-variables), and [custom domains](https://render.com/docs/custom-domains).
