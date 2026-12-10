# Campus Resolve Ledger — Environment Configuration Inventory

> **Security Rule:** Never commit `.env` files or real credentials. Use placeholders only in documentation and examples.

## 1. Backend Environment Variables (`backend/.env` / Render Environment)

| Variable | Purpose | Required | Dev / Default | Production Requirement | Validation | Secret? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `PORT` | HTTP server port (`0.0.0.0`) | Optional | `5000` | Provided by Render (`process.env.PORT`) | `parseInt(..., 10)` | No |
| `NODE_ENV` | Runtime mode | Optional | `development` | **Must be `production`** | Checked at startup / `trust proxy` / test hooks | No |
| `DB_HOST` | MySQL hostname | **Required** | `localhost` | Managed MySQL 8 host | Fatal error if missing (`getDbConfig`) | No |
| `DB_PORT` | MySQL TCP port | Optional | `3306` | `3306` (or host port) | `parseInt(..., 10)` | No |
| `DB_USER` | Runtime DB user | **Required** | `crl_app` | `crl_app` (DML-only) | Fatal error if missing | No |
| `DB_PASSWORD` | Runtime DB password | **Required** | None | Strong random password | Fatal error if empty/missing | **Yes** |
| `DB_NAME` | Target MySQL schema | **Required** | `campus_resolve_ledger_crl` *(local dev/test only)* | **Separate dedicated production DB** (e.g. `<your_production_mysql_db>`) | Fatal error if missing | No |
| `DB_CONNECTION_LIMIT` | Pool max connections | Optional | `10` | Sized to instance count | `parseInt(..., 10)` | No |
| `DB_SSL` | Enable MySQL TLS | Optional | `false` / unset (non-TLS local) | `true` for cloud MySQL requiring TLS | `String(DB_SSL).toLowerCase() === 'true'` (`rejectUnauthorized: true`) | No |
| `DB_SSL_CA` | Inline CA PEM cert | Optional | Unset | Cloud MySQL CA PEM (supports `\n` escapes) | Passed to `ssl.ca` when `DB_SSL=true` | No |
| `DB_SSL_CA_PATH` | Path to CA PEM file | Optional | Unset | Filesystem path to CA PEM file | Read via `fs.readFileSync`; fatal config error if unreadable | No |
| `JWT_SECRET` | HS256 signing key | **Required** | None | Random >= 32 chars | Fatal startup exit if `< 32` chars | **Yes** |
| `JWT_EXPIRES_IN` | JWT TTL | Optional | `1d` | `1d` (or shorter) | Passed to `jsonwebtoken` | No |
| `CLIENT_URL` | Allowed CORS origin | Optional | `http://localhost:5173` | **Exact Vercel HTTPS origin** (e.g. `https://<app>.vercel.app`) | Used in `cors({ origin })` | No |
| `TRUST_PROXY` | Bounded Express `trust proxy` hop count | Optional | Unset (`1` auto-enabled in `production`) | `1` (single reverse-proxy hop; never `true`) | Parsed as non-negative integer in `app.js` | No |
| `RESOLUTION_UPLOAD_DIR` | Evidence storage path | Optional | `backend/uploads/resolutions` | `/var/data/uploads/resolutions` (Render Persistent Disk) | Resolved path containment check | No |
| `SCHEDULER_INTERVAL_MS` | Scheduler tick interval | Optional | `60000` | `>= 1000` ms | Fatal startup exit if `< 1000` or non-int | No |
| `REMINDER_DEADLINE_HOURS` | R1 reminder window | Optional | `24` | Positive integer | Fatal startup exit if `< 1` | No |
| `REMINDER_EXTENSION_HOURS` | R2 reminder window | Optional | `24` | Positive integer | Fatal startup exit if `< 1` | No |
| `REMINDER_VERIFICATION_HOURS` | R3 reminder window | Optional | `48` | Positive integer | Fatal startup exit if `< 1` | No |
| `ESCALATION_LEVEL2_HOURS` | Level-2 escalation window | Optional | `24` | Positive integer | Fatal startup exit if `< 1` | No |
| `DISABLE_SCHEDULER` | Disable background ticks | Optional | `false` | `false` (or `true` on secondary nodes) | Boolean string check | No |

### Database TLS, Proxy & Security Rules
- **Local vs. Production Database:** `campus_resolve_ledger_crl` is strictly the **local development/test database** (and `campus_resolve_ledger` is the original untouched baseline). Production must use a **separately provisioned MySQL 8 database**.
- **MySQL TLS:** Local MySQL can run without TLS (`DB_SSL` unset or `false`). Cloud MySQL with `DB_SSL=true` enforces `rejectUnauthorized: true` with valid CA verification (`DB_SSL_CA` or `DB_SSL_CA_PATH`); certificate verification is **never** disabled.
- **Bounded Proxy Trust:** `TRUST_PROXY` must remain a bounded integer hop count (`1` behind Render's reverse proxy) and must never be set to `true` (unbounded proxy trust).

### Migration / Verification Script Variables (CLI Only — Never Set on Runtime `crl_app` Process)

| Variable | Purpose | Secret? |
| :--- | :--- | :--- |
| `DB_MIGRATOR_USER` | Privileged DDL migration user (`crl_migrator`) | No |
| `DB_MIGRATOR_PASSWORD` | Password for `crl_migrator` | **Yes** |
| `VERIFY_DB_USER` | Read-only/verification user for postflight | No |
| `VERIFY_DB_PASSWORD` | Password for verification user | **Yes** |

## 2. Frontend Environment Variables (`frontend/.env` / Vercel)

> Variables prefixed with `VITE_` are embedded into the static client bundle at **build time** (`npm run build`). Never place secrets in `VITE_*` variables.

| Variable | Purpose | Required | Dev / Default | Production (Vercel) Requirement |
| :--- | :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | Backend API base URL | Optional in dev | `http://localhost:5000/api` | **Must be set** at build time to Render HTTPS API URL (e.g. `https://<render-service>.onrender.com/api`) |

### Vercel Project Settings
- **Root Directory:** `frontend`
- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **SPA Routing:** Configured in `frontend/vercel.json` to rewrite non-asset routes to `/index.html` while preserving `/assets/`, `/favicon.ico`, and `/robots.txt`.
