# Task 30 — Production Deployment Preparation & Configuration Audit

**Project:** Campus Resolve Ledger

---

## 1. Actual Application Architecture
- **Frontend:** React `19.3.1` + React Router `7.18.5` + Vite `8.3.6` (`frontend/package.json`). Production build command: `npm run build` (`vite build` -> `frontend/dist/`). Source maps are disabled by default in `frontend/vite.config.js`.
- **Backend:** Node.js ESM + Express `5.3.0` (`backend/package.json`). Production start command: `NODE_ENV=production node src/server.js`.
- **API Base URL:** Configured in `frontend/src/utils/api.js` via `import.meta.env.VITE_API_BASE_URL` (build-time Vite variable; falls back to `http://localhost:5000/api` in local dev).
- **Database:** MySQL `8.0.46` (`mysql2/promise` pool in `backend/src/config/database.js`, `connectionLimit: 10` default, `utf8mb4`, `enableKeepAlive: true`).
- **Authentication:** `jsonwebtoken` (`HS256`, `JWT_SECRET >= 32` chars enforced by `getJwtSecret()`) + `bcryptjs` + live MySQL user/role/active check in `authenticate.js` on every request.
- **Evidence Storage:** Multer memory storage -> 16-byte magic-byte signature validation (`detectVerifiedMimeType`) -> UUID filenames written to `RESOLUTION_UPLOAD_DIR` (default `backend/uploads/resolutions/`), served only via authenticated `GET /api/resolutions/:id/attachments/:attachmentId`.
- **Scheduler:** `SchedulerService.startScheduler(pool)` starts on HTTP listen (`server.js`), uses MySQL advisory lock `GET_LOCK('crl_escalation_scheduler', 0)`, and drains cleanly via `SchedulerService.stopScheduler()` on `SIGTERM`/`SIGINT`.
- **Security & Health:** Helmet, CORS (`CLIENT_URL`), 1 MB JSON body limit (`413` on `PayloadTooLargeError`), `express-rate-limit` on `/api/auth/login` and `/api/auth/register`, and `GET /api/health`.

---

## 2. Environment Variable Inventory

| Variable | Side | Required | Purpose | Sensitive? | Phase | Example Placeholder |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `PORT` | Backend | Optional (`5000`) | HTTP listen port | No | Runtime | `5000` |
| `NODE_ENV` | Backend | Optional (`development`) | Runtime mode (`production` disables test hooks) | No | Runtime | `production` |
| `DB_HOST` | Backend | **Required** | MySQL host | No | Runtime | `db.internal.example` |
| `DB_PORT` | Backend | Optional (`3306`) | MySQL TCP port | No | Runtime | `3306` |
| `DB_USER` | Backend | **Required** | DML-only runtime DB user | No | Runtime | `crl_app` |
| `DB_PASSWORD` | Backend | **Required** | Runtime DB password | **Yes** | Runtime | `<STRONG_APP_DB_PASSWORD>` |
| `DB_NAME` | Backend | **Required** | Target MySQL schema | No | Runtime | `campus_resolve_ledger_crl` |
| `DB_CONNECTION_LIMIT` | Backend | Optional (`10`) | Pool max connections | No | Runtime | `10` |
| `JWT_SECRET` | Backend | **Required** | HS256 signing key (`>= 32` chars) | **Yes** | Runtime | `<32+_CHAR_RANDOM_SECRET>` |
| `JWT_EXPIRES_IN` | Backend | Optional (`1d`) | JWT lifetime | No | Runtime | `1d` |
| `CLIENT_URL` | Backend | Optional (`http://localhost:5173`) | Explicit CORS allowed origin | No | Runtime | `https://crl.example.edu` |
| `RESOLUTION_UPLOAD_DIR` | Backend | Optional (`uploads/resolutions`) | Persistent non-public evidence path | No | Runtime | `/var/data/crl/uploads` |
| `SCHEDULER_INTERVAL_MS` | Backend | Optional (`60000`) | Tick interval (`>= 1000` ms) | No | Runtime | `60000` |
| `REMINDER_DEADLINE_HOURS` | Backend | Optional (`24`) | R1 approaching-deadline window | No | Runtime | `24` |
| `REMINDER_EXTENSION_HOURS` | Backend | Optional (`24`) | R2 extension-review window | No | Runtime | `24` |
| `REMINDER_VERIFICATION_HOURS` | Backend | Optional (`48`) | R3 verification window | No | Runtime | `48` |
| `ESCALATION_LEVEL2_HOURS` | Backend | Optional (`24`) | Level-2 escalation window | No | Runtime | `24` |
| `DISABLE_SCHEDULER` | Backend | Optional (`false`) | Disable scheduler ticks on secondary nodes | No | Runtime | `false` |
| `DB_MIGRATOR_USER` | CLI Only | For migrations | DDL migration user | No | CLI | `crl_migrator` |
| `DB_MIGRATOR_PASSWORD` | CLI Only | For migrations | Migrator password | **Yes** | CLI | `<MIGRATOR_PASSWORD>` |
| `VERIFY_DB_USER` | CLI Only | Optional | Postflight verification user | No | CLI | `crl_verifier` |
| `VERIFY_DB_PASSWORD` | CLI Only | Optional | Verification password | **Yes** | CLI | `<VERIFIER_PASSWORD>` |
| `VITE_API_BASE_URL` | Frontend | **Required in Prod** | Public backend `/api` URL | No | **Build-time** | `https://crl.example.edu/api` |

**Bundle Secret Check:** Inspected `frontend/dist/assets/*.js` — `0` occurrences of `JWT_SECRET`, `DB_PASSWORD`, or `DB_MIGRATOR`.

---

## 3. Database, Storage, Scheduler & Proxy Assessment
- **Database Permissions:** Verified `crl_app`@`localhost` has `SELECT, INSERT, UPDATE, DELETE` only on `campus_resolve_ledger_crl.*` (no DDL privileges). Migrations 001–004 are applied and postflight-verified.
- **Evidence Persistence:** `RESOLUTION_UPLOAD_DIR` is configurable via env var, isolated from web root, and survives restarts if backed by a persistent host/mounted volume. **Condition:** Production deployment must mount a persistent volume (and shared volume if multi-instance) and back it up alongside MySQL.
- **Scheduler Multi-Instance Safety:** `SchedulerService` uses MySQL `GET_LOCK('crl_escalation_scheduler', 0)` so concurrent instances skip overlapping ticks (`scheduler_lock_skipped`), and supports `DISABLE_SCHEDULER=true` on secondary replicas.
- **HTTPS, Proxy, CORS & Rate Limiting:**
  - **Already Implemented:** Helmet headers, strict `CLIENT_URL` CORS, `1 MB` JSON limit (`413`), `/api/auth/login` & `/api/auth/register` rate limiters, and error-handler stack redaction.
  - **Hosting-Provider Configuration Required:** TLS/HTTPS termination at reverse proxy (Nginx/ALB), SPA fallback routing for `frontend/dist/`, `app.set('trust proxy', 1)` (or proxy-level rate limiting) so `express-rate-limit` sees real client IPs instead of `127.0.0.1`, and `CLIENT_URL` / `VITE_API_BASE_URL` set to the production HTTPS origin.
- **Backup & Recovery Readiness:** Documented in [BACKUP_RECOVERY.md](./BACKUP_RECOVERY.md) and [OPERATIONS.md](./OPERATIONS.md); automated backup cron jobs and restore drills have **not** yet been executed on target production infrastructure.

---

## 4. Documentation Changes
- Updated [OPERATIONS.md](./OPERATIONS.md) (§3) to document that `trust proxy` is not currently set in `backend/src/app.js` and must be configured (or rate-limited at the reverse proxy) behind Nginx/ALB.
- Existing `DEPLOYMENT.md`, `ENVIRONMENT.md`, `DATABASE.md`, and `BACKUP_RECOVERY.md` accurately reflect the codebase.

---

## 5. Remaining Deployment Blockers & Verdict
1. Target hosting provider, domain, TLS certificate, and production `CLIENT_URL` / `VITE_API_BASE_URL` not yet provisioned.
2. Persistent shared volume for `RESOLUTION_UPLOAD_DIR` and synchronized automated MySQL + evidence backup jobs not yet provisioned/tested.
3. Reverse-proxy `trust proxy` / global authenticated API rate limiting not yet configured at the edge.

**Readiness Verdict:** **Ready with conditions** — application code, database schema/grants, scheduler locking, and documentation are production-ready; cutover awaits target infrastructure provisioning listed above.
