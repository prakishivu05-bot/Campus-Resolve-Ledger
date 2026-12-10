# Campus Resolve Ledger — Deployment Runbook (Vercel + Render + MySQL 8)

## 1. Deployment Architecture

```mermaid
flowchart LR
    Client["Browser / Mobile Client"] -->|HTTPS 443| Vercel["Vercel Frontend (Vite dist/ + vercel.json SPA)"]
    Client -->|"HTTPS /api/*"| Render["Render Web Service (Node 22.x LTS, 0.0.0.0:PORT)"]
    Render -->|"mysql2 Pool + TLS + GET_LOCK"| MySQL[("Managed MySQL 8.0 (<your_production_mysql_db>)")]
    Render -->|"UUID Files (Single Instance)"| Disk["Render Persistent Disk (/var/data/uploads/resolutions)"]
```

### External Dependencies & Required Services
- **Node.js:** `>= 20.0.0` (`engines.node` in `package.json`; **Node 22.x LTS** recommended on Render and Vercel; tested locally on `v24.13.1`).
- **Frontend Host:** Vercel (root directory `frontend`, `npm run build`, output `dist`, SPA rewrite in `frontend/vercel.json`).
- **Backend Host:** Render Web Service (root directory `backend`, `npm install`, `npm start`, health check `/api/health`, `TRUST_PROXY=1`).
- **Database:** Persistent **Managed MySQL 8.0+** (`utf8mb4` / `utf8mb4_unicode_ci`, InnoDB, `GET_LOCK`/`RELEASE_LOCK` support) with TLS (`DB_SSL=true`, `DB_SSL_CA` or `DB_SSL_CA_PATH`).
  - **Important:** Production must use a **separately provisioned MySQL 8 database** (`<your_production_mysql_db>`), completely separate from both `campus_resolve_ledger` (original baseline) and `campus_resolve_ledger_crl` (local development/test database).
- **Evidence Storage:**
  - **Initial Single-Instance Staging:** Render Persistent Disk mounted at `/var/data` with `RESOLUTION_UPLOAD_DIR=/var/data/uploads/resolutions` (supports **1 backend instance only**).
  - **Multi-Instance Production Requirement:** Future migration from local `multer.diskStorage` to persistent object storage (S3 / Cloudflare R2) is required before horizontal scaling.

---

## 2. Step-by-Step Deployment Procedure

### 2.1 Prerequisites
- Node.js 22.x LTS on Render and Vercel.
- Dedicated Managed MySQL 8.0+ database (`<your_production_mysql_db>`) reachable over TLS from Render.
- Separate MySQL accounts provisioned: `crl_migrator` (DDL + DML for migrations only) and `crl_app` (DML only: `SELECT, INSERT, UPDATE, DELETE` for runtime).

### 2.2 Production Database Initialization & Migrations

#### Fresh Production Installation
1. Create the empty database `<your_production_mysql_db>` (`utf8mb4`, `utf8mb4_unicode_ci`).
2. Grant `crl_migrator` DDL/DML privileges on `<your_production_mysql_db>.*`, and grant `crl_app` DML-only privileges (`SELECT, INSERT, UPDATE, DELETE`) on `<your_production_mysql_db>.*`.
3. Execute migrations in strict numerical order using `crl_migrator`:
   1. `backend/migrations/001_initial_schema.sql`
   2. `backend/migrations/002_seed_reference_data.sql`
   3. `backend/migrations/003_add_student_identifier_unique.sql`
   4. `backend/migrations/004_escalation_and_reminders.sql` (or `node backend/scripts/apply_migration_004.js`)

#### Checking / Upgrading an Already-Migrated Database
1. Run **preflight** before any migration:
   ```bash
   node backend/scripts/verify_migration_004.js --preflight
   ```
2. If state is `applied`, **skip** execution (never blindly rerun `004`). If `clean_unapplied`, run `node backend/scripts/apply_migration_004.js`. If `partial`, abort and inspect missing artifacts.
3. Run **postflight**:
   ```bash
   node backend/scripts/verify_migration_004.js --postflight
   ```

### 2.3 Render Backend Deployment (`backend/`)
- **Root Directory:** `backend`
- **Build Command:** `npm install`
- **Start Command:** `npm start` (`node src/server.js`, binds `0.0.0.0:process.env.PORT`)
- **Health Check Path:** `/api/health`
- **Persistent Disk:** Mount at `/var/data` and set `RESOLUTION_UPLOAD_DIR=/var/data/uploads/resolutions`.
- **Environment Variables:** Configure `NODE_ENV=production`, `DB_HOST`, `DB_PORT`, `DB_USER=crl_app`, `DB_PASSWORD`, `DB_NAME=<your_production_mysql_db>`, `DB_SSL=true`, `DB_SSL_CA` (or `DB_SSL_CA_PATH`), `JWT_SECRET` (`>= 32` random chars), `CLIENT_URL=https://<your-vercel-domain>`, `TRUST_PROXY=1`, and `RESOLUTION_UPLOAD_DIR=/var/data/uploads/resolutions` (see [ENVIRONMENT.md](./ENVIRONMENT.md)). Never commit `.env` files.
- **Note on Free/Sleeping Tiers:** Render free-tier web services sleep when idle and will miss scheduled reminder/escalation ticks; use an always-on instance for production.

### 2.4 Vercel Frontend Deployment (`frontend/`)
- **Root Directory:** `frontend`
- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variable (Build-Time):** `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api`
- **SPA Routing:** `frontend/vercel.json` rewrites non-asset routes (`"/((?!assets/|favicon\\.ico|robots\\.txt).*)"`) to `"/index.html"`, supporting direct loads and browser refreshes on `/login`, `/student-dashboard`, `/faculty-dashboard`, `/hod-dashboard`, `/admin-dashboard`, and other routes while preserving static asset delivery.

### 2.5 Persistent Upload Storage Rules
- Ensure `RESOLUTION_UPLOAD_DIR` points to the persistent, non-public mount (`/var/data/uploads/resolutions`).
- **Never** expose `uploads/` via `express.static` or public web roots; downloads are served only through authenticated, complaint-authorized API endpoints (`GET /api/resolutions/:id/attachments/:attachmentId`).

### 2.6 Health Checks & Smoke Tests
1. `GET /api/health` returns `200 OK` with `{ "success": true, "status": "healthy" }`.
2. Verify `SchedulerService` logs `scheduler_started` and `scheduler_tick_completed`.
3. Verify login via `POST /api/auth/login` and authenticated profile via `GET /api/auth/me`.
4. Verify direct refresh on `/login` and `/student-dashboard` on Vercel returns `200 OK` without `404`.

### 2.7 Rollback Procedure
- **Application rollback:** Redeploy the previous Render/Vercel commit and restart the service.
- **Database rollback:** Restore from the pre-deployment MySQL snapshot (see [BACKUP_RECOVERY.md](./BACKUP_RECOVERY.md)) paired with the matching `RESOLUTION_UPLOAD_DIR` disk snapshot.
