# Refuel Hub

Refuel Hub is a full-stack mobile sports nutrition platform for coordinating a moving refuel truck, customer pre-orders, athlete memberships, run-club partners and crew operations across Bengaluru fitness hubs.

## Problem

Runners and fitness communities often need reliable recovery nutrition immediately after training, while mobile vendors need live control over route stops, orders and inventory.

## Solution

Refuel Hub connects:

- customers browsing a nutrition menu and placing pickup orders;
- crew members managing route stops and order statuses;
- members and run clubs coordinating preferred stops and rewards;
- administrators reviewing operational activity and unit economics.

## How It Works

1. A customer chooses an active Refuel Hub pickup stop.
2. The customer pre-orders from the nutrition menu.
3. The API prices the order and records it as unpaid for collection.
4. Crew members update order and live-location status.
5. Customers track their orders and active stop.

## Implemented Features

- Landing page and responsive customer/vendor entry points
- Customer and crew authentication
- Persistent SQLite-backed API data
- Nutrition menu with categories and ratings
- Pickup order creation and status management
- Customer order history and live stop view
- Calendar-based crew order management
- Members, streaks and run-club partner management
- Live route simulation and vehicle status controls
- Crew chat
- Operational analytics and an interactive unit-economics calculator
- Server-priced orders with payment due at collection

## User Roles

| Role | Capabilities |
|---|---|
| Customer | Browse menu, sign in/register, place pre-orders, view order history and live stop |
| Vendor/Crew | Manage orders and provider status for the configured provider |
| Administrator | Uses the crew console for operational administration |

## Technology Stack

- React 18 and Create React App
- Express.js
- Node.js 22
- SQLite through `node:sqlite`
- Docker and Docker Compose
- nginx for production frontend serving

## System Architecture

```text
Browser / React SPA
        |
        | /api requests
        v
Nginx reverse proxy (production) --> Express API --> SQLite database
                                  |
                                  --> Seed data in db.json
```

For local development, the React proxy forwards `/api` requests to `http://localhost:5000`.

## Project Structure

```text
refuelhub/
├── backend/
│   ├── server.js       Express API and route handlers
│   ├── db.js           SQLite initialization and persistence
│   ├── db.json         Seed data
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── pages/      Landing and application screens
│   │   ├── components/ Shared dialogs and payment UI
│   │   ├── context/    Authentication state
│   │   └── styles/     Global, dashboard and login styling
│   └── nginx.conf
├── docker-compose.yml
└── README.md
```

## Installation

### Requirements

- Node.js 22.13+
- npm
- Docker and Docker Compose (optional)

### Backend

```bash
cd backend
npm install
cp .env.example .env.local
npm start
```

The backend runs on `http://localhost:5000`.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env
npm start
```

The frontend runs on `http://localhost:3000`.

## Environment configuration

Use the same site for React and /api. For local development, npm start in backend reads .env.local. The earlier backend/.env is ignored. Never copy secrets into the frontend. For the single-port demo set APP_ORIGIN=http://localhost:5000. For CRA use http://localhost:3000.

| Variable | Purpose |
|---|---|
| NODE_ENV | Set production in the deployed process for HTTPS-only session cookies and startup checks |
| APP_ORIGIN | Exact public HTTPS origin in production, including any nonstandard port, without trailing slash |
| ADMIN_EMAIL, ADMIN_PASSWORD | One operator account, required in production |
| VENDOR_EMAIL, VENDOR_PASSWORD, VENDOR_PROVIDER_ID | Optional single vendor, e.g. provider prov-truck-1 |
| TRUST_PROXY | Set 1 only behind one isolated reverse proxy that overwrites X-Forwarded-For |
| REFUELHUB_DB_FILE | SQLite path on persistent storage |

Use unique random staff passwords of 15–128 characters injected from a secret manager. Leave both credentials blank to disable a local staff role. Rotate by updating the environment and restarting. Never expose the API directly with proxy trust enabled.

### Accounts and upgrade

Back up existing databases securely before starting this version. First startup disables legacy accounts and removes their plaintext credential fields. Anyone using the old demo must register again. Historical orders remain staff-only. Never associate old accounts or orders by display name. Backups and old database pages can retain sensitive data. Start with clean storage for a real deployment and rotate previously used passwords.

Public signup creates customers only. Customer sessions use an eight-hour HttpOnly, SameSite=Strict cookie. Sessions and rate limits are in memory and reset on restart. Run one process. API writes require a matching Origin or, for non-browser clients without Origin, X-Refuel-Request set to 1. Send JSON bodies. The orders endpoint accepts providerId, items (an array of objects with numeric id and positive integer quantity), fulfillmentMode (hub_pickup or route_handoff) and optional expectedTotal. A stale price returns 409. Online payment and subscription activation endpoints are disabled.

## Docker

Compose explicitly runs in development mode. Supply optional staff variables through the shell or root .env. Use this setup for private demos with synthetic data only. See the [launch checklist](LAUNCH.md) before considering public access.

```bash
docker compose up --build
```

Open http://127.0.0.1:3000. Nginx forwards /api to the internal backend. Compose publishes only the loopback frontend port. Local .env files and SQLite databases are excluded from image builds.
The frontend waits for the API health check before starting, and SQLite data is stored in the `refuelhub-data` volume.

### Single-port demo

After installing dependencies in both `backend` and `frontend`, run this from the project root:

```bash
npm run demo
```

This builds the frontend and serves it with the API at `http://localhost:5000`. The demo database remains in `backend/data/refuelhub.db` between restarts.

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | API health |
| POST | `/api/auth/register` | Register a customer |
| POST | `/api/auth/login` | Log in |
| GET/PATCH | `/api/location` | Read/update live location |
| POST | `/api/location/simulate` | Move to the next route stop |
| GET | `/api/providers/nearby` | Find providers around a latitude/longitude and radius |
| GET | `/api/routes/match` | Match providers to a saved or custom athlete route |
| GET/POST | `/api/orders` | Read/create orders |
| PATCH/DELETE | `/api/orders/:id` | Update/delete an order |
| GET | /api/auth/session | Current session |
| POST | /api/auth/logout | Revoke session |
| GET | /api/members/me | Customer membership by account ID |
| GET/POST/PATCH/DELETE | `/api/members` | Member operations |
| GET/POST/PATCH/DELETE | `/api/partners` | Partner operations |
| GET | `/api/menu` | Nutrition menu |
| POST | `/api/menu/:id/rate` | Rate a menu item |
| GET/POST | `/api/feedback` | Read/submit athlete feedback |
| POST | `/api/route-requests` | Request a community route stop |
| GET | `/api/business-model` | Commission, delivery and subscription totals |
| GET/POST | `/api/chat` | Administrator chat |
| GET | `/api/analytics` | Analytics and spoilage data |
| GET | `/api/stats` | Dashboard summary |

## Screenshots

Add exported screenshots of the landing page, customer portal and crew dashboard here before the public release.

## Testing

```bash
npm run build:frontend
npm run test:backend
```

The backend tests use a temporary SQLite database and do not modify the demo database.

## Persistence and Payment Limitations

- Orders and operational data persist in `backend/data/refuelhub.db`.
- Included athlete feedback and operating records are seeded demo data. They are illustrative, not evidence of real-world athlete validation; use consented pilot submissions before making validation claims.
- Revenue, cost, and expansion figures are planning scenarios, not audited results or a committed forecast.
- Orders remain unpaid. Collection reconciliation and gateway integration are outstanding.
- Live GPS route movement is simulated within the application. No external telemetry provider is required.
- Complete the launch checklist before inviting customers.

## Future Scope

- Add verified account recovery, staff MFA and individually provisioned operator accounts
- Integrate a live payment gateway and signature verification
- Integrate real GPS and weather providers
- Expand CI coverage with browser checkout and access control tests
- Deploy with TLS and managed persistence
