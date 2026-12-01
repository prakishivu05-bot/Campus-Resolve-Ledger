# Campus Resolve Ledger — Deployment Runbook

## 1. Deployment Architecture

```mermaid
flowchart LR
    Client["Browser / Mobile Client"] -->|HTTPS 443| Proxy["Reverse Proxy (Nginx / Caddy)"]
    Proxy -->|"Static Assets (dist/)"| Frontend["React SPA (Vite Build)"]
    Proxy -->|"/api/*"| Backend["Node.js Express API (:5000)"]
    Backend -->|"mysql2 Pool + Advisory Lock"| MySQL[("MySQL 8.0+ (campus_resolve_ledger_crl)")]
    Backend -->|"Read/Write UUID Files"| Storage["Persistent Volume (uploads/resolutions/)"]
```

### External Dependencies & Required Services
- **Node.js**: v20+ LTS (tested on v24.x)
- **MySQL**: v8.0.46+ (InnoDB, `utf8mb4`, `GET_LOCK`/`RELEASE_LOCK` advisory lock support)
- **Reverse Proxy**: Nginx/Caddy/ALB for TLS termination, SPA fallback (`try_files $uri /index.html`), and `/api` forwarding
- **Persistent Disk / Volume**: Shared or host-mounted persistent storage for `RESOLUTION_UPLOAD_DIR` (default: `backend/uploads/resolutions/`)

---

## 2. Step-by-Step Deployment Procedure

### 2.1 Prerequisites
- Node.js LTS and npm installed on build/runtime hosts
- MySQL 8.0+ server reachable from the backend host
- Separate MySQL accounts provisioned: `crl_migrator` (DDL + DML for migrations) and `crl_app` (DML only for runtime)

### 2.2 Environment Setup
1. Configure `backend/.env` using [ENVIRONMENT.md](./ENVIRONMENT.md) (never commit `.env`).
2. Configure `frontend/.env.production` with `VITE_API_BASE_URL=https://your-domain.example/api`.

### 2.3 Database Creation & Permissions
For a **fresh environment**:
1. Create the database `campus_resolve_ledger_crl` (`utf8mb4`, `utf8mb4_unicode_ci`).
2. Grant `crl_migrator` DDL/DML privileges on `campus_resolve_ledger_crl.*`.
3. Grant `crl_app` only `SELECT, INSERT, UPDATE, DELETE` (plus `EXECUTE` if needed) on `campus_resolve_ledger_crl.*`.

### 2.4 Migration Execution (Fresh vs. Existing)

#### Fresh Installation
Execute migrations in strict numerical order using `crl_migrator`:
1. `backend/migrations/001_initial_schema.sql`
2. `backend/migrations/002_seed_reference_data.sql`
3. `backend/migrations/003_add_student_identifier_unique.sql`
4. `backend/migrations/004_escalation_and_reminders.sql` (or `node backend/scripts/apply_migration_004.js`)

#### Upgrading an Already-Migrated Database
1. Run **preflight** before any migration:
   ```bash
   node backend/scripts/verify_migration_004.js --preflight
   ```
2. If state is `applied`, **skip** execution. If `clean_unapplied`, run `node backend/scripts/apply_migration_004.js`. If `partial`, abort and inspect missing artifacts.
3. Run **postflight**:
   ```bash
   node backend/scripts/verify_migration_004.js --postflight
   ```

### 2.5 Backend Deployment
```bash
cd backend
npm ci --omit=dev
NODE_ENV=production node src/server.js
```
Use a process manager (PM2, systemd, or container orchestrator) with `SIGTERM` graceful shutdown enabled so `SchedulerService.stopScheduler()`, HTTP server, and MySQL pool drain cleanly.

### 2.6 Frontend Build & Deployment
```bash
cd frontend
npm ci
npm run build
```
Serve `frontend/dist/` via Nginx/CDN with SPA fallback to `index.html`.

### 2.7 Persistent Upload Storage
- Ensure `RESOLUTION_UPLOAD_DIR` points to a persistent, non-public directory outside the web root.
- Ensure the Node.js runtime user has read/write permissions on `RESOLUTION_UPLOAD_DIR`.
- **Never** expose `uploads/` via `express.static` or Nginx static location.

### 2.8 Health Checks & Smoke Tests
1. `GET /api/health` returns `200 OK` with `{ "success": true }`.
2. Verify `SchedulerService` logs `scheduler_started` and `scheduler_tick_completed`.
3. Verify login via `POST /api/auth/login` and authenticated profile via `GET /api/auth/me`.

### 2.9 Rollback Procedure
- **Application rollback:** Redeploy the previous backend/frontend artifact tag and restart the service.
- **Database rollback:** Restore from the pre-deployment MySQL snapshot (see [BACKUP_RECOVERY.md](./BACKUP_RECOVERY.md)) paired with the matching `RESOLUTION_UPLOAD_DIR` filesystem snapshot.
