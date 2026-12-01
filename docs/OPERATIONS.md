# Campus Resolve Ledger — Operations & Monitoring Guide

## 1. Server Lifecycle & Graceful Shutdown
- Startup (`backend/src/server.js`) validates `JWT_SECRET` (>= 32 chars) and `loadEscalationPolicy()`, then starts HTTP listening and `SchedulerService.startScheduler(pool)`.
- On `SIGTERM` / `SIGINT`, `gracefulShutdown` stops the scheduler (awaiting in-flight tick completion), closes the HTTP server, and drains the MySQL connection pool.

## 2. Scheduler Multi-Instance Safety
- `SchedulerService` uses a MySQL session advisory lock (`GET_LOCK('crl_escalation_scheduler', 0)`).
- If multiple backend instances are deployed, only one instance acquires the lock per tick; others skip cleanly (`acquired: false`) without duplicate reminders or escalations.
- Alternatively, set `DISABLE_SCHEDULER=true` on secondary web replicas and run a single dedicated worker or primary instance with `DISABLE_SCHEDULER=false`.

## 3. Security & Traffic Controls
- **Helmet:** Enabled globally in `backend/src/app.js`.
- **CORS:** Restricted to `CLIENT_URL`.
- **Body Limits:** `express.json({ limit: '1mb' })`; oversized payloads return `413`.
- **Rate Limiting & Reverse Proxy:** Auth endpoints (`POST /api/auth/login`, `POST /api/auth/register`) are protected via `express-rate-limit`. Note: `app.set('trust proxy', ...)` is **not** currently configured in `backend/src/app.js`; when deploying behind Nginx/ALB, configure `trust proxy` (or enforce per-IP rate limiting at the reverse proxy) so proxied requests do not share a single `127.0.0.1` rate-limit bucket. Global authenticated API rate limiting should also be enforced at the reverse proxy.

## 4. Logging & Monitoring Strategy
Current logs emit to `stdout`/`stderr`:
- **Scheduler:** Structured JSON (`ts`, `component: 'SchedulerService'`, `event`, `eligibleReminders`, `dispatchedReminders`, `escalationsCreated`, `failures`).
- **Unhandled Errors:** `[Internal Error Handler]` logs method, URL, errorName, and errorMessage server-side without leaking stack traces to clients.
- **Recommended Stack:**
  1. Forward `stdout`/`stderr` from PM2/systemd/Docker to centralized log aggregation (e.g., journald, Loki, or CloudWatch).
  2. Alert on `failures > 0` in `SchedulerService` logs, `[Internal Error Handler]` spikes, and `/api/health` non-200 responses.
  3. Monitor disk utilization on the `RESOLUTION_UPLOAD_DIR` mount (alert at 80% capacity) and MySQL connection count.
