# Campus Resolve Ledger — Environment Configuration Inventory

> **Security Rule:** Never commit `.env` files or real credentials. Use placeholders only in documentation and examples.

## 1. Backend Environment Variables (`backend/.env`)

| Variable | Purpose | Required | Dev / Default | Production Requirement | Validation | Secret? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `PORT` | HTTP server port | Optional | `5000` | Explicit port behind reverse proxy | `parseInt(..., 10)` | No |
| `NODE_ENV` | Runtime mode | Optional | `development` | **Must be `production`** | Checked at startup / test hooks | No |
| `DB_HOST` | MySQL hostname | **Required** | None | Explicit DB host | Fatal error if missing (`getDbConfig`) | No |
| `DB_PORT` | MySQL TCP port | Optional | `3306` | `3306` (or custom) | `parseInt(..., 10)` | No |
| `DB_USER` | Runtime DB user | **Required** | None | `crl_app` (DML-only) | Fatal error if missing | No |
| `DB_PASSWORD` | Runtime DB password | **Required** | None | Strong random password | Fatal error if empty/missing | **Yes** |
| `DB_NAME` | Target MySQL schema | **Required** | None | `campus_resolve_ledger_crl` | Fatal error if missing | No |
| `DB_CONNECTION_LIMIT` | Pool max connections | Optional | `10` | Sized to instance count | `parseInt(..., 10)` | No |
| `JWT_SECRET` | HS256 signing key | **Required** | None | Random >= 32 chars | Fatal startup exit if `< 32` chars | **Yes** |
| `JWT_EXPIRES_IN` | JWT TTL | Optional | `1d` | `1d` (or shorter) | Passed to `jsonwebtoken` | No |
| `CLIENT_URL` | Allowed CORS origin | Optional | `http://localhost:5173` | **Explicit HTTPS origin** | Used in `cors({ origin })` | No |
| `RESOLUTION_UPLOAD_DIR` | Evidence storage path | Optional | `backend/uploads/resolutions` | Persistent non-public volume | Resolved path containment check | No |
| `SCHEDULER_INTERVAL_MS` | Scheduler tick interval | Optional | `60000` | `>= 1000` ms | Fatal startup exit if `< 1000` or non-int | No |
| `REMINDER_DEADLINE_HOURS` | R1 reminder window | Optional | `24` | Positive integer | Fatal startup exit if `< 1` | No |
| `REMINDER_EXTENSION_HOURS` | R2 reminder window | Optional | `24` | Positive integer | Fatal startup exit if `< 1` | No |
| `REMINDER_VERIFICATION_HOURS` | R3 reminder window | Optional | `48` | Positive integer | Fatal startup exit if `< 1` | No |
| `ESCALATION_LEVEL2_HOURS` | Level-2 escalation window | Optional | `24` | Positive integer | Fatal startup exit if `< 1` | No |
| `DISABLE_SCHEDULER` | Disable background ticks | Optional | `false` | `false` (or `true` on secondary nodes) | Boolean string check | No |

### Migration / Verification Script Variables (CLI Only — Never Set on Runtime `crl_app` Process)

| Variable | Purpose | Secret? |
| :--- | :--- | :--- |
| `DB_MIGRATOR_USER` | Privileged DDL migration user (`crl_migrator`) | No |
| `DB_MIGRATOR_PASSWORD` | Password for `crl_migrator` | **Yes** |
| `VERIFY_DB_USER` | Read-only/verification user for postflight | No |
| `VERIFY_DB_PASSWORD` | Password for verification user | **Yes** |

## 2. Frontend Environment Variables (`frontend/.env`)

> Variables prefixed with `VITE_` are embedded in the client bundle at build time. Never place secrets in `VITE_*` variables.

| Variable | Purpose | Required | Dev / Default | Production Requirement |
| :--- | :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | Backend API base URL | Optional in dev | `http://localhost:5000/api` | **Must be set** to public HTTPS API URL (e.g., `https://crl.example.edu/api`) |
