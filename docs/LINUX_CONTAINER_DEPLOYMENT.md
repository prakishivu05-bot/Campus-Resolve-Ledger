# Campus Resolve Ledger (CRL) — Linux Container Deployment Guide (Existing Caddy Integration)

This guide explains how to deploy the **Campus Resolve Ledger** Express backend, **MySQL 8.0**, and **persistent evidence storage** on a Linux server using either **Docker Engine + Docker Compose** or **Podman + Podman Compose**, while integrating safely with the server's **already-running Caddy reverse proxy**.

The React/Vite frontend remains hosted on Vercel (`https://campus-resolve-ledger.vercel.app`) and connects to your Linux backend API over HTTPS through the existing Caddy proxy.

---

## Coexistence & Architecture Guarantees

- **No second reverse proxy:** CRL does **not** run a Caddy container and does **not** bind host ports `80` or `443`.
- **Existing Caddy preserved:** CRL does **not** modify, replace, or overwrite your existing `Caddyfile`, TLS certificates, redirects, headers, or other hosted sites.
- **Private MySQL:** `mysql` runs only on the internal `crl_internal` bridge network; port `3306` is **never** published to the host.
- **Configurable upstream port:** By default, `backend` binds only to loopback `127.0.0.1:${BACKEND_HOST_PORT:-5050}:5000` (never `0.0.0.0`).
- **Single Scheduler Guarantee:** `backend` runs with `deploy.replicas: 1` and MySQL `GET_LOCK('crl_escalation_scheduler', 0)` so `SchedulerService` executes in exactly one instance.
- **Explicit Migrations:** Containers never run SQL migrations automatically on boot. Migrations `001`–`008` are run explicitly via `scripts/migrate-prod.sh`.

| Service | Image | Exposure | Persistent Volume |
| :--- | :--- | :--- | :--- |
| `mysql` | `docker.io/library/mysql:8.0` | Internal `crl_internal` network only (`3306` **not** published) | `crl_mysql_data:/var/lib/mysql` |
| `backend` | Built from `./backend/Dockerfile` (`node:22-alpine`) | `127.0.0.1:${BACKEND_HOST_PORT:-5050}:5000` (and optional `PROXY_NETWORK_NAME` via `docker-compose.proxy-net.yml`) | `crl_uploads_data:/var/lib/crl/uploads` |

---

## A. Step 1 — Inspect Existing Caddy Setup FIRST (Do Not Assume)

Before starting CRL or choosing a networking mode, check how Caddy is currently running on the Linux server:

```bash
# 1. Check if Caddy runs as a host systemd service
systemctl status caddy --no-pager || true
which caddy || true
sudo ss -tulpn | grep -E ':80\b|:443\b' || true

# 2. Check if Caddy runs inside Docker
docker ps --filter "ancestor=caddy" --format "table {{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Ports}}" 2>/dev/null || true
docker ps --format "table {{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Ports}}" 2>/dev/null | grep -i caddy || true

# 3. Check if Caddy runs inside Podman
podman ps --format "table {{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Ports}}" 2>/dev/null | grep -i caddy || true
```

If Caddy is **containerized**, inspect its attached network name and `Caddyfile` path:
```bash
# Docker example (replace <caddy_container_name>)
docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' <caddy_container_name>
docker inspect -f '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{"\n"}}{{end}}' <caddy_container_name>

# Podman example
podman inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' <caddy_container_name>
```

Choose your integration mode based on what you observed:
- **Option A — Host-installed Caddy (`systemd` service):** Use the default `docker-compose.yml` loopback binding (`127.0.0.1:${BACKEND_HOST_PORT:-5050}:5000`).
- **Option B — Containerized Caddy:** Use `docker-compose.yml` + `docker-compose.proxy-net.yml` so `backend` joins Caddy's existing container network (`PROXY_NETWORK_NAME`) with hostname alias `crl-backend:5000`.

---

## B. Prerequisites & Sizing

- Linux server (Ubuntu 22.04/24.04 LTS, Debian 12, or RHEL/Rocky/AlmaLinux 9). **Docker Desktop is not required on Linux servers.**
- DNS `A`/`AAAA` record for your chosen API domain (e.g., `crl-api.example.edu`) pointing to the server.
- Minimum: 1 vCPU, 2 GB RAM, 20 GB SSD. Recommended: 2 vCPU, 4 GB RAM, 40 GB SSD.
- Keep `3306/tcp` and `5050/tcp` closed externally (`5050` is already bound only to `127.0.0.1`).

---

## C. Installing Docker Engine or Podman (If Not Already Installed)

### Docker Engine + Docker Compose (Ubuntu / Debian)
```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg git openssl
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER" && newgrp docker
```

### Podman + Podman Compose (Ubuntu / Debian or RHEL 9)
```bash
# Ubuntu/Debian:
sudo apt-get update && sudo apt-get install -y podman podman-compose git openssl curl
# RHEL/Rocky/AlmaLinux 9:
sudo dnf -y install podman podman-compose git openssl curl
```
For rootless Podman long-running services after SSH logout:
```bash
loginctl enable-linger "$USER"
```
*(No unprivileged port sysctl is needed for CRL because CRL does not bind ports 80 or 443.)*

---

## D. Repository & Environment Setup

```bash
git clone https://github.com/prakishivu05-bot/Campus-Resolve-Ledger.git
cd Campus-Resolve-Ledger
git checkout main
chmod +x scripts/migrate-prod.sh scripts/backup-prod.sh scripts/restore-test.sh

cp .env.compose.example .env.prod
chmod 600 .env.prod
```

Generate secrets and update `.env.prod`:
```bash
openssl rand -hex 64      # -> JWT_SECRET
openssl rand -base64 24   # -> DB_PASSWORD and MYSQL_ROOT_PASSWORD (use distinct passwords)
```

Key settings in `.env.prod`:
- `BACKEND_HOST_PORT=5050` (change if `127.0.0.1:5050` is already in use on the host)
- `PROXY_NETWORK_NAME=<existing_caddy_network>` *(only if using Option B containerized Caddy)*
- `CLIENT_URL=https://campus-resolve-ledger.vercel.app`
- `DB_NAME=campus_resolve_ledger_prod`
- `DB_USER=crl_app`
- `DB_PASSWORD=...`
- `MYSQL_ROOT_PASSWORD=...`
- `JWT_SECRET=...`
- `UPLOAD_STORAGE_DIR=/var/lib/crl/uploads`
- `LIFECYCLE_V2_ENABLED=false` (keep `false` until migrations `001`–`008` are verified)

---

## E. Starting CRL Containers

### Option A — Host-Installed Caddy (Loopback Upstream `127.0.0.1:5050`)

**Docker:**
```bash
docker compose --env-file .env.prod build backend
docker compose --env-file .env.prod up -d
docker compose --env-file .env.prod ps
```

**Podman:**
```bash
COMPOSE_CMD="podman-compose"   # or "podman compose"
$COMPOSE_CMD --env-file .env.prod build backend
$COMPOSE_CMD --env-file .env.prod up -d
$COMPOSE_CMD --env-file .env.prod ps
```

Verify the backend health endpoint locally on loopback before touching Caddy:
```bash
curl -sS http://127.0.0.1:5050/api/health
```

### Option B — Containerized Caddy (Shared External Network)

Ensure `PROXY_NETWORK_NAME` in `.env.prod` matches the existing Caddy container's network, then start CRL with the network override:

**Docker:**
```bash
docker compose -f docker-compose.yml -f docker-compose.proxy-net.yml --env-file .env.prod build backend
docker compose -f docker-compose.yml -f docker-compose.proxy-net.yml --env-file .env.prod up -d
```

**Podman:**
```bash
COMPOSE_CMD="podman-compose"
$COMPOSE_CMD -f docker-compose.yml -f docker-compose.proxy-net.yml --env-file .env.prod build backend
$COMPOSE_CMD -f docker-compose.yml -f docker-compose.proxy-net.yml --env-file .env.prod up -d
```

---

## F. Running Migrations `001`–`008` Explicitly

Run migrations once `mysql` is `healthy`:
```bash
# Docker
ENV_FILE=.env.prod ./scripts/migrate-prod.sh

# Podman
COMPOSE_CMD="podman-compose" ENV_FILE=.env.prod ./scripts/migrate-prod.sh
```

After `migrate-prod.sh` succeeds, enable Lifecycle V2 in `.env.prod` and recreate only `backend`:
```bash
sed -i 's/^LIFECYCLE_V2_ENABLED=false/LIFECYCLE_V2_ENABLED=true/' .env.prod
docker compose --env-file .env.prod up -d backend
# (or include -f docker-compose.proxy-net.yml if using Option B)
```

---

## G. Caddy Reverse-Proxy Directive (Administrator Manual Addition)

**Do NOT overwrite the existing Caddyfile.** Have the server administrator append **only** the new site block below to the existing Caddy configuration (for example `/etc/caddy/Caddyfile` or an imported file in `/etc/caddy/conf.d/crl.caddy`), preserving all existing global options, TLS settings, headers, and other sites.

### For Option A (Host-Installed Caddy)
```caddyfile
crl-api.example.edu {
    encode gzip zstd

    reverse_proxy 127.0.0.1:5050 {
        header_up Host {host}
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-For {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
}
```
*(Replace `crl-api.example.edu` with your actual domain and `5050` with your configured `BACKEND_HOST_PORT` if changed.)*

### For Option B (Containerized Caddy on Shared Network)
```caddyfile
crl-api.example.edu {
    encode gzip zstd

    reverse_proxy crl-backend:5000 {
        header_up Host {host}
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-For {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
}
```

> **Note:** Caddy automatically provisions Let's Encrypt TLS certificates for the new domain and proxies HTTPS without affecting any other site blocks.

---

## H. Safe Caddy Validation, Reload & Verification

Only after the administrator reviews and adds the directive above:

### If Caddy runs on the host (`systemd`)
```bash
# 1. Validate syntax without disrupting running sites
sudo caddy validate --config /etc/caddy/Caddyfile

# 2. Graceful zero-downtime reload
sudo systemctl reload caddy
sudo systemctl status caddy --no-pager

# 3. Verify CRL HTTPS endpoint AND existing hosted sites
curl -i https://crl-api.example.edu/api/health
curl -I https://existing-site.example.edu
```

### If Caddy runs in a container
```bash
# 1. Validate syntax inside the existing Caddy container
docker exec <caddy_container_name> caddy validate --config /etc/caddy/Caddyfile

# 2. Graceful zero-downtime reload
docker exec <caddy_container_name> caddy reload --config /etc/caddy/Caddyfile

# 3. Verify CRL HTTPS endpoint AND existing hosted sites
curl -i https://crl-api.example.edu/api/health
curl -I https://existing-site.example.edu
```
*(Replace `docker` with `podman` if using Podman.)*

In your **Vercel** project (`campus-resolve-ledger`), set `VITE_API_BASE_URL=https://crl-api.example.edu` and redeploy the frontend if needed.

---

## I. Backup, Restore & Updates

### Backup (MySQL + Persistent Evidence Uploads)
```bash
ENV_FILE=.env.prod ./scripts/backup-prod.sh
# Podman: COMPOSE_CMD="podman-compose" ENV_FILE=.env.prod ./scripts/backup-prod.sh
```

### Non-Destructive Restore Verification
```bash
ENV_FILE=.env.prod ./scripts/restore-test.sh ./backups/crl_<timestamp>
```

### Update & Rollback
```bash
ENV_FILE=.env.prod ./scripts/backup-prod.sh
git rev-parse HEAD > .last_good_commit
git pull origin main
docker compose --env-file .env.prod build backend
docker compose --env-file .env.prod up -d
```
Rollback: `git checkout "$(cat .last_good_commit)" && docker compose --env-file .env.prod build backend && docker compose --env-file .env.prod up -d`.

---

## J. Final Verification Checklist

- [ ] No second Caddy container is running (`docker ps` / `podman ps` shows only `mysql` and `backend` for CRL).
- [ ] CRL does not bind ports `80`, `443`, or `3306` on `0.0.0.0`.
- [ ] `curl -s https://crl-api.example.edu/api/health` returns `200 OK` with `"database":"connected"`.
- [ ] Existing Caddy-hosted applications continue responding normally after `caddy reload`.
- [ ] Backend logs show `SchedulerService` started once (`scheduler_started`).
- [ ] All 6 roles and both append-only triggers (`trg_cvh_no_update`, `trg_cvh_no_delete`) exist in MySQL.
- [ ] `./scripts/backup-prod.sh` and `./scripts/restore-test.sh` pass cleanly.
