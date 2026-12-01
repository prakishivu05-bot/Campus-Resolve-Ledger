# Campus Resolve Ledger: Institutional Production Readiness Audit

**Document:** `backend/docs/institutional-production-readiness-audit.md`  
**Date:** November 2026  
**Auditor:** Principal Enterprise Security & Database Reliability Engineering  
**Scope:** Institutional Deployment, Security Hardening, Database Reliability, and Governance Audit  
**Target Environment:** Accredited Engineering Colleges & Higher Education Institutions  

---

## Executive Summary

This audit assesses the readiness of **Campus Resolve Ledger (CRL)** for enterprise deployment across an engineering college serving 3,000–10,000 students and 300–800 faculty/staff members.

The backend demonstrates exemplary engineering standards: strict ACID transactions, InnoDB row-level locking (`SELECT ... FOR UPDATE`), cryptographic RBAC, magic-byte file signature validation, immutable audit logging, and 100% pass rates across 290 unit and integration tests. 

However, institutional readiness is not purely code-level. Transitioning to production requires addressing critical architectural and operational gaps: automated database migrations, offsite evidence backup, refresh token lifecycle management, structured error logging, and institutional governance policies (such as academic year rollovers, HOD transitions, and batch student provisioning).

This document establishes the security findings, database reliability evaluations, target deployment architectures, maintenance protocols, and institutional decision matrices necessary for governing body approval.

---

## 1. Security & Vulnerability Audit

All components of the backend security pipeline were evaluated against OWASP Top 10 API Security Risks (2023) and higher education data privacy standards.

### 1.1 Findings Summary & Classification

| ID | Category | Finding Description | Severity | Status / Recommendation |
|---|---|---|---|---|
| **SEC-01** | Authentication | **Live Database User & Role Re-Validation:** JWTs verify user identity, but every request re-queries MySQL (`SELECT is_active, role_name FROM users WHERE id = ?`) to verify active account status and current role, neutralizing stale token privilege escalation. | Low (Positive) | **Compliant.** Excellent architecture. |
| **SEC-02** | Token Lifecycle | **Stateless Single-Token JWT without Revocation:** JWTs have a fixed expiry (`JWT_EXPIRES_IN=1d`) with no token blacklist or refresh token rotation. A compromised token remains valid until expiry unless the user account is deactivated in DB. | **Medium** | Implement short-lived access tokens (15m) paired with database-backed refresh tokens and explicit revocation on logout. |
| **SEC-03** | Password Security | **Bcrypt Hashing with Minimum 10 Salt Rounds:** Handled via `bcrypt.hash(password, 10)` in `AuthService.registerStudent`. Password hashes are strictly stripped from all query results and controller responses. | Low (Positive) | **Compliant.** Industry-standard hashing. |
| **SEC-04** | Brute Force | **Rate Limiting on Authentication Endpoints:** Public routes utilize `express-rate-limit` (10 login attempts per 15 mins; 10 registrations per hour per IP). | Low (Positive) | **Compliant.** Anti-brute force and anti-credential-stuffing active. |
| **SEC-05** | API Rate Limiting | **Absence of Rate Limiting on Authenticated Endpoints:** Authenticated routes (`POST /api/complaints`, `POST /api/complaints/:id/resolutions`) lack request throttling, exposing the server to denial-of-service or storage exhaustion. | **Medium** | Add a global authenticated rate limiter (e.g. 120 requests/min per user). |
| **SEC-06** | Injection | **Comprehensive Parameterized SQL Queries:** 100% of SQL queries across all services utilize prepared statements with `?` parameter substitution. No raw string concatenation exists in database calls. | Low (Positive) | **Compliant.** Complete SQL injection protection. |
| **SEC-07** | Input Validation | **Strict Zod Runtime Schema Validation:** All user inputs (auth, complaints, commitments, extensions, resolutions, verifications, notifications) are sanitized and validated with Zod before database execution. | Low (Positive) | **Compliant.** Malformed or oversized payloads rejected with 400 Bad Request. |
| **SEC-08** | File Upload Security | **Magic Byte Inspection & File Isolation:** Resolution evidence files undergo 5-layer security: (1) Multer memory buffering, (2) 16-byte magic number verification (`detectVerifiedMimeType`), (3) Cryptographic UUID filename rewriting, (4) Storage outside web root (`uploads/resolutions/`), (5) 10 MB and 5-file caps. | Low (Positive) | **Compliant.** Polyglot file injection and MIME spoofing strictly prevented. |
| **SEC-09** | File Traversal | **Download Authorization & Traversal Prevention:** Attachment downloads enforce role-based access checks and sanitize filenames with `path.basename` and UUID regex matching (`/^[a-f0-9-]{36}\.[a-z]{3,4}$/i`). Direct directory traversal (`../../`) is impossible. | Low (Positive) | **Compliant.** Robust file access security. |
| **SEC-10** | Data Privacy | **Student Submitter Privacy in Resolution History:** Submitter email addresses are redacted from resolution history when viewed by students to prevent internal faculty/staff email harvesting. | Low (Positive) | **Compliant.** Data minimization enforced. |
| **SEC-11** | Department Isolation | **Departmental Authorization Boundaries:** Staff and HOD accounts cannot view, assign, or verify complaints outside their assigned department unless holding Administrator privileges. | Low (Positive) | **Compliant.** Multi-department institutional isolation enforced. |
| **SEC-12** | Auditability | **Immutable Audit Trail:** All state changes (`complaint_created`, `complaint_assigned`, `commitment_created`, `extension_approved`, `resolution_submitted`, `complaint_closed`, `complaint_reopened`) are recorded in an append-only `audit_logs` table with actor ID, IP address, and JSON diffs. | Low (Positive) | **Compliant.** Comprehensive institutional accountability. |
| **SEC-13** | Secrets Management | **Environment Secrets Validation:** Database credentials and JWT secrets (`JWT_SECRET` minimum 32 chars) throw fatal startup exceptions if missing rather than falling back to default keys. | Low (Positive) | **Compliant.** Prevents accidental unconfigured boots. |

---

## 2. Database Reliability & Concurrency Audit

### 2.1 MySQL 8.0 Schema & Integrity
- **Engine & Character Set:** MySQL 8.0.46 InnoDB with `utf8mb4` character set and `utf8mb4_unicode_ci` collation, supporting full multilingual Unicode text, special symbols, and emoji.
- **Foreign Key Constraints:** All relations (`complaints` &rarr; `users`, `complaints` &rarr; `departments`, `commitments` &rarr; `complaints`, `deadline_extensions` &rarr; `commitments`, `resolutions` &rarr; `complaints`, `attachments` &rarr; `resolutions`, `notifications` &rarr; `users`) enforce strict foreign keys.
- **Referential Integrity:** Deletions of parent records are protected via `ON DELETE RESTRICT` on business entities. Status history, audit logs, and notifications maintain referential integrity.

### 2.2 Concurrency & Transaction Boundaries
- **Pessimistic Row-Level Locking:** High-contention operations (e.g. `verifyResolution`, `approveExtension`, `assignComplaint`) employ `SELECT ... FOR UPDATE` inside transactions.
  - *Proof:* In Task 8.2B.1 integration audit, simultaneous concurrent acceptance and dispute requests were serialized by InnoDB row locks, ensuring exactly one winner succeeded (HTTP 200) and conflicting races were safely rejected (HTTP 400).
- **Atomic Rollback Guarantee:** In Task 9.3B audit, injected failures during notification creation proved that the outer business transaction rolled back completely, leaving zero orphaned records in MySQL.
- **Connection Pool Configuration:** Configured via `mysql2/promise` with `connectionLimit: 10`, `waitForConnections: true`, `queueLimit: 0`, and `enableKeepAlive: true` (10s heartbeat).

### 2.3 Identified Database Reliability Risks
1. **Migration Tooling Absence:** Migrations currently consist of loose SQL files (`001_initial_schema.sql`, `002_seed_reference_data.sql`, `003_add_student_identifier_unique.sql`) run manually via CLI. There is no automated migration runner (e.g., Umzug, Knex, or Flyway) tracking executed migrations in a `schema_migrations` table.
2. **Missing Database Backup Automation:** The repository contains no automated database backup scripts or cron definitions for binary log archiving.
3. **Evidence Storage Disconnect from Database Snapshots:** Evidence files reside on local filesystem disk (`uploads/resolutions/`). A MySQL database backup does not include the physical attachment files. If MySQL is restored to an earlier snapshot without restoring the corresponding filesystem files, attachment records will point to non-existent disk files (orphaned storage).

---

## 3. Recommended Production Deployment Architecture

For an engineering college campus, the deployment architecture must balance security, local intranet performance, disaster recovery, and operational simplicity.

```mermaid
flowchart TD
    subgraph PublicInternet["Public Campus Intranet / Internet"]
        Users["Students & Faculty (Browsers / Mobile)"]
    end

    subgraph EdgeLayer["Edge & Security Layer"]
        Nginx["Nginx Reverse Proxy (SSL/TLS 1.3 Termination, Gzip, Rate Limiting)"]
    end

    subgraph ApplicationLayer["Application Layer (Supervised Host)"]
        ReactApp["Vite React Production Build (Static Asset Cache)"]
        NodeCluster["Node.js Backend (PM2 Supervised Cluster - 2 to 4 Workers)"]
    end

    subgraph DataLayer["Persistence Layer"]
        MySQL["MySQL 8.0.46 Enterprise Database (InnoDB, UTF8MB4, Binary Logs)"]
        LocalStorage["Encrypted Private Volume (/var/crl/uploads)"]
        BackupStorage["Offsite S3 / NAS Backup (Nightly Dumps + WAL)"]
    end

    Users -->|HTTPS :443| Nginx
    Nginx -->|Serve /| ReactApp
    Nginx -->|Proxy /api| NodeCluster
    NodeCluster -->|TCP Connection Pool :3306| MySQL
    NodeCluster -->|POSIX I/O| LocalStorage
    MySQL -.->|Automated mysqldump| BackupStorage
    LocalStorage -.->|Nightly rsync| BackupStorage
```

### 3.1 Component Specifications

#### A. Edge & Web Layer: Nginx Reverse Proxy
- **Role:** SSL/TLS termination, HTTP/2 enforcement, security header injection, static file serving, and upstream load balancing.
- **Security Configuration:**
  - Enforce TLS 1.3 with modern cipher suites.
  - HTTP Strict Transport Security (HSTS): `max-age=31536000; includeSubDomains`.
  - Rate limiting zone: `limit_req_zone $binary_remote_addr zone=api_limit:10m rate=30r/s;`.
  - Client request body limit: `client_max_body_size 55M;` (to accommodate up to 5x 10MB evidence uploads).

#### B. Frontend: React Static Asset Hosting
- Build command: `npm run build` in `frontend/`.
- Served directly by Nginx with immutable cache headers for hashed assets (`/assets/*.js`, `/assets/*.css` with `Cache-Control: public, max-age=31536000, immutable`).
- `index.html` configured with `Cache-Control: no-cache` to ensure instant updates upon new releases.

#### C. Backend: Node.js Express Application
- **Process Supervision:** Managed via **PM2** in cluster mode:
  ```json
  {
    "apps": [{
      "name": "campus-resolve-backend",
      "script": "src/server.js",
      "instances": "max",
      "exec_mode": "cluster",
      "max_memory_restart": "500M",
      "env_production": {
        "NODE_ENV": "production",
        "PORT": 5000
      }
    }]
  }
  ```
- **Process Resilience:** PM2 automatically restarts worker processes on uncaught exceptions and starts on system boot (`pm2 startup`).

#### D. Database: Dedicated MySQL 8.0 Instance
- Dedicated database server with minimum 4 vCPUs, 8 GB RAM, and high-IOPS SSD.
- `innodb_buffer_pool_size` configured to 60-70% of available RAM (e.g. 5 GB).
- Binary logging enabled (`log_bin=ON`) for point-in-time recovery.

#### E. Evidence Storage: Dedicated Encrypted Mount
- Directory `/var/crl/uploads/resolutions` mounted on an encrypted filesystem (LUKS).
- Restrictive POSIX permissions: Owned by the `node` process user with permissions `0700`.

---

## 4. Institutional Operational Requirements & Governance

Deploying software in an academic institution requires clear boundaries between technical capabilities and college management policies.

### 4.1 Technical Requirements vs. College Governance Policies

```
+--------------------------------------------------------------------------------+
|                        INSTITUTIONAL GOVERNANCE                                |
+------------------------------------+-------------------------------------------+
| TECHNICAL IMPLEMENTATION (ENGINEERING)| COLLEGE POLICIES (MANAGEMENT APPROVAL) |
+------------------------------------+-------------------------------------------+
| • Student USN / ID regex validation| • USN format standardization (e.g. 1BI...) |
| • Password complexity rules        | • Staff onboarding & offboarding protocols |
| • Departmental RBAC enforcement    | • Academic year rollover date & rules     |
| • Transactional status tracking    | • Maximum allowable deadline extensions   |
| • Evidence upload & MIME sniffing  | • Confidentiality & anonymous reporting   |
| • 10MB file cap & UUID rewriting   | • Data retention and purge period (years) |
| • Read-only immutable audit logs   | • Disciplinary grievance escalation path  |
+------------------------------------+-------------------------------------------+
```

### 4.2 Key Operational Lifecycle Scenarios

#### Scenario A: College-Wide Student Onboarding (Incoming Batches)
- **Technical Requirement:** At the start of each academic year (August/September), 1,000+ new first-year students join.
- **Current Limitation:** Students must self-register one-by-one via `/register`.
- **Recommendation:** Implement an Administrative CSV batch-upload endpoint (`POST /api/admin/students/batch-import`) allowing the Academic Registrar to import authorized USN rosters, student names, and official institutional emails. Pre-registered students activate their accounts on first login.

#### Scenario B: Faculty & Staff Turnover / Department Head Changes
- **Technical Requirement:** When a professor steps down as Department Head, departmental authority must transition seamlessly.
- **Mechanism:** In the database, `departments.department_head_id` points to `users.id`.
- **Operational Protocol:** Updating `departments.department_head_id` automatically transitions HOD dashboard authority and extension approval permissions to the incoming professor, while the outgoing professor's role reverts to `Staff` without breaking historical complaint assignment records.

#### Scenario C: Academic Year Rollover & Data Archival
- **Policy Question for College Management:** How long should resolved complaints, student dispute remarks, and photographic evidence be retained?
- **Recommendation:**
  - **Active State:** Maintain complaints from the current academic year in the primary query index.
  - **Archival State:** Complaints older than 3 years transition to `archived` status. Audit logs and status histories are preserved permanently for statutory compliance (e.g., AICTE, NBA, or NAAC accreditation inspections). Evidence files older than 5 years can be moved to cold storage (AWS S3 Glacier).

#### Scenario D: Confidential Complaints & Whistleblower Protection
- **Current State:** Frontend has an `isConfidential` toggle in `SubmitComplaint.jsx`.
- **Policy Requirement:** Institutional management must define who can view confidential grievances (e.g., College Grievance Redressal Committee vs. regular departmental HODs).

---

## 5. Maintenance, Monitoring & Disaster Recovery Plan

### 5.1 Backup & Recovery Strategy

| Backup Type | Frequency | Tool / Command | Retention | Destination |
|---|---|---|---|---|
| **Database Full Backup** | Daily at 02:00 AM | `mysqldump --single-transaction --quick --routines --triggers` | 30 Days | Encrypted Local NAS + Offsite S3 Bucket |
| **MySQL Binary Logs** | Continuous (Hourly flush) | `mysqladmin flush-logs` / WAL archive | 7 Days | Offsite S3 Bucket |
| **Evidence Files** | Nightly at 03:00 AM | `rsync -avz --delete /var/crl/uploads/` | 90 Days | Offsite S3 / Remote Object Store |
| **Full VM / Volume Snapshot**| Weekly | Cloud / Hypervisor Snapshot | 4 Weeks | Cloud Storage |

#### Disaster Recovery (DR) Protocol
- **Recovery Time Objective (RTO):** < 1 hour to restore database and services.
- **Recovery Point Objective (RPO):** < 1 hour of data loss using daily full backup + binary logs.
- **Testing Cadence:** Mandatory quarterly restoration rehearsal into an isolated staging environment.

### 5.2 Structured Logging & Health Monitoring
- **Current State:** Standard `console.log` / `console.error` and Express error middleware.
- **Production Requirement:**
  1. Replace console logging with a structured JSON logger (e.g. `pino` or `winston`) outputting timestamped, level-tagged records (`{"level":"info","time":"...","action":"complaint_assigned","userId":25}`).
  2. Implement an application performance monitoring (APM) agent (e.g. Sentry or Prometheus + Grafana).
  3. External uptime monitoring polling `GET /api/health` every 60 seconds with SMS/email alerts to campus network administrators on consecutive failures.

### 5.3 Dependency & Patch Management
- Automated dependency auditing using `npm audit` integrated into CI/CD pipelines.
- Monthly review of Node.js LTS security advisories.

---

## 6. Comprehensive Risk Register

The following prioritized risk register details the top operational, technical, and compliance risks identified during the audit:

| Risk Description | Severity | Likelihood | Impact | Required Mitigation |
|---|---|---|---|---|
| **R-01: Disconnected Frontend Mock Layer**<br>Frontend operates purely on localStorage mock data; real complaints and audits in MySQL are not updated by users. | **Critical** | **High** | Critical operational failure; no institutional grievances are recorded in the ledger. | Complete Task 10.1 Phase 1–4 integrations to wire frontend components to real backend APIs. |
| **R-02: Missing Automated Database Migration Framework**<br>Manual SQL script execution during server updates risks schema divergence and failed releases. | **High** | **Medium** | Database downtime, schema inconsistencies between environments. | Adopt an automated migration runner (e.g. Umzug or Knex) tracking migrations in a `schema_migrations` table. |
| **R-03: Evidence File Backup Synchronization Gap**<br>Database dumps do not back up physical files in `uploads/resolutions/`, risking broken file links after a restore. | **High** | **Medium** | Loss of official resolution evidence, accreditation non-compliance. | Pair database snapshots with atomic filesystem snapshots or migrate storage to S3/MinIO. |
| **R-04: Single-Token JWT without Revocation Mechanism**<br>Deactivated staff or compromised student tokens remain valid for 24 hours. | **Medium** | **Medium** | Unauthorized access until token expiration. | Implement 15-minute access tokens paired with revocable database refresh tokens. |
| **R-05: Absence of Authenticated Rate Limiting**<br>Authenticated users could flood `POST /api/complaints` or attachment uploads, exhausting storage. | **Medium** | **Low** | Disk exhaustion, denial of service for other campus users. | Add per-user authenticated rate limiting (120 req/min) and max complaint submissions per day (e.g. 10/day). |
| **R-06: Storage Exhaustion on Local Host**<br>High-resolution photos from campus issues accumulating over years could fill host disk. | **Medium** | **Medium** | Server crash when disk reaches 100%. | Configure disk space monitoring alerts (>80% threshold) and image optimization/compression on upload. |
| **R-07: Intranet Network Partitioning**<br>Host server located on campus intranet becoming unreachable from student hostels or off-campus. | **Medium** | **High** | Students unable to log complaints or verify resolutions within SLA deadlines. | Host application on college DMZ with reverse proxy or reputable educational cloud provider. |

---

## 7. Institutional Decision Matrix (Requiring College Approval)

Before launching Campus Resolve Ledger to faculty and students, the following governance questions must be submitted to and approved by College Management:

1. **Student Account Provisioning Policy:**
   - *Option A:* Open self-registration using valid college USN format (current implementation).
   - *Option B (Recommended):* Registrar batch-imports official student roster; students claim accounts using college email.
2. **SLA Deadlines & Extension Ceilings:**
   - Formalize the default resolution SLA by category (e.g., Infrastructure: 7 days, IT: 3 days, Facilities: 5 days).
   - Establish maximum number of deadline extensions permissible per complaint (e.g. maximum 2 extensions, max 14 days cumulative).
3. **Evidence & Data Retention Period:**
   - Define statutory retention window for resolution proofs and dispute remarks (Recommended: 4 academic years to cover a complete student cohort).
4. **Escalation Hierarchy for Breached Commitments:**
   - Define exact protocol when a commitment is breached: Does it escalate to Department Head after 24 hours, and Principal/Management after 72 hours?
5. **Grievance Privacy & Disclosure:**
   - Decide whether complaint titles in the ledger can be viewed institution-wide (transparency) or strictly by the complainant, assigned technician, and HOD (privacy). Current backend enforces strict privacy.

---

## 8. Prioritized Implementation Roadmap

```
Phase A: Integration & Frontend Wiring (Weeks 1-2)
  [ ] Wire React components to real backend APIs (Task 10.1 Phases 1-5).
  [ ] Eliminate all hardcoded mock arrays and localStorage dependencies.

Phase B: Reliability & Automation Tooling (Weeks 3-4)
  [ ] Integrate automated migration runner (Umzug/Knex).
  [ ] Configure PM2 cluster mode and Nginx reverse proxy with TLS 1.3.
  [ ] Set up automated daily MySQL dump + rsync offsite backup scripts.

Phase C: Security & Operational Hardening (Weeks 5-6)
  [ ] Implement short-lived JWTs with database-backed refresh tokens.
  [ ] Add authenticated rate limiters.
  [ ] Build administrative batch student onboarding CSV endpoint.

Phase D: Pilot Department Launch & UAT (Weeks 7-8)
  [ ] Pilot rollout with Computer Science & Engineering (CSE) department.
  [ ] User acceptance testing with 50 students, 10 faculty, and CSE HOD.
  [ ] Campus-wide rollout following management review.
```
