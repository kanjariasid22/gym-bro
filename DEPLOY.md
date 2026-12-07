# GymBro — deploy guide (AWS EC2 + Docker Compose)

This guide gets the **current** app live on a single Linux EC2 instance.

**What the code already does for you**

- Multi-stage frontend Docker build (builds the SPA inside the image)
- nginx serves the UI and proxies `/api/` → the FastAPI container
- **Caddy** publishes **80/443** (HTTPS) and reverse-proxies to `web` — `web` must **not** bind host port 80
- SQLite + memory data persist in a host folder `./data`

**What you do manually**

- Create/configure the EC2 machine, security group, and `.env`
- Copy the project onto the server and run Compose
- Point DNS at the instance; set `CORS_ORIGINS` to `https://your.domain`
- Smoke-test in the browser

---

## Architecture (after deploy)

```
Browser  →  https://your.domain
              │
              ▼
         [caddy :80/:443]
              │
              ▼
         [web: nginx :80]   (internal)
           ├─ /          → static React SPA
           └─ /api/...   → proxy → [api: uvicorn :8000]
                                      └─ ./data (SQLite + memory)
```

Local development is unchanged: Vite on `:5173`, API on `:8000`.

**Port conflict note:** If you see `Bind for 0.0.0.0:80 failed: port is already allocated`, something (usually an old `gym-bro-caddy-1` or `web`) already owns 80. Do not publish `80:80` on `web` when Caddy is in use.

---

## Prerequisites

- AWS account
- An SSH key pair in AWS (or you’ll create one in the console)
- Your project pushed to GitHub/GitLab **or** a way to copy files (scp/rsync)
- Values ready for:
  - `GEMINI_API_KEY`
  - `GROQ_API_KEY`
  - a strong `JWT_SECRET`
  - an `AUTH_KEY` (invite string for signup)

---

## Step 1 — Launch an EC2 instance

1. AWS Console → **EC2** → **Launch instance**.
2. Name: e.g. `gymbro`.
3. AMI: **Ubuntu Server 24.04 LTS** (or 22.04).
4. Instance type: **t2.micro** or **t3.micro** (free-tier eligible if available).
5. Key pair: create/download a `.pem` (keep it private). On Windows you can use it with PowerShell OpenSSH or PuTTY.
6. Network — create/select a security group with inbound rules:

   | Type  | Port | Source        | Why                          |
   |-------|------|---------------|------------------------------|
   | SSH   | 22   | My IP         | Admin access                 |
   | HTTP  | 80   | 0.0.0.0/0     | Public website               |

   Do **not** open 8000 publicly (API is reached only via nginx `/api`).

7. Storage: **20–30 GB** gp3 is fine (SQLite + memory grow slowly).
8. Launch. Note the **Public IPv4 address** (e.g. `3.110.x.x`).

---

## Step 2 — SSH into the instance

**Windows (PowerShell):**

```powershell
# Fix key permissions once (OpenSSH)
icacls.exe $env:USERPROFILE\.ssh\gymbro.pem /inheritance:r
icacls.exe $env:USERPROFILE\.ssh\gymbro.pem /grant:r "$($env:USERNAME):(R)"

ssh -i $env:USERPROFILE\.ssh\gymbro.pem ubuntu@YOUR_EC2_PUBLIC_IP
```

Replace path/IP as needed. User for Ubuntu AMIs is usually `ubuntu`.

---

## Step 3 — Install Docker on the instance

On the EC2 shell:

```bash
sudo apt update
sudo apt install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin

sudo usermod -aG docker ubuntu
```

Log out and SSH back in so the `docker` group applies:

```bash
exit
# then ssh again
docker --version
docker compose version
```

---

## Step 4 — Get the code onto the server

### Option A — Git clone (preferred)

```bash
cd ~
git clone https://github.com/YOUR_USER/gym-bro.git
cd gym-bro
```

Use your real repo URL. If the repo is private, set up a deploy key or HTTPS token.

### Option B — Copy from your PC (no Git remote)

From **your PC** (PowerShell), with the project at `d:\projects\ai-learning\gym-bro`:

```powershell
scp -i $env:USERPROFILE\.ssh\gymbro.pem -r `
  d:\projects\ai-learning\gym-bro\backend,`
  d:\projects\ai-learning\gym-bro\frontend,`
  d:\projects\ai-learning\gym-bro\docker-compose.yml,`
  d:\projects\ai-learning\gym-bro\.env.example,`
  d:\projects\ai-learning\gym-bro\README.md,`
  d:\projects\ai-learning\gym-bro\DEPLOY.md `
  ubuntu@YOUR_EC2_PUBLIC_IP:~/gym-bro/
```

Or zip locally, upload one archive, unzip on the server. **Do not upload your local `.env`** if it has secrets you don’t want on that machine—or do, if that *is* the production env (see next step).

---

## Step 5 — Create production `.env` on the server

```bash
cd ~/gym-bro
cp .env.example .env
nano .env   # or vim
```

Set at least:

```env
GEMINI_API_KEY=your-gemini-key
GEMINI_MODEL=gemini-3.1-flash-lite
GEMINI_FAST_MODEL=gemini-3.1-flash-lite

GROQ_API_KEY=your-groq-key
GROQ_MODEL=qwen/qwen3.8-27b
GROQ_FAST_MODEL=qwen/qwen3.8-27b

JWT_SECRET=generate-a-long-random-string-here
AUTH_KEY=your-private-invite-string

# Paths — Compose also forces these; keep them as-is for the volume mount
DATABASE_URL=sqlite:///./data/gymbro.db
MEMORY_DATA_DIR=./data/memory

# Must match how users open the site in the browser (no trailing slash)
CORS_ORIGINS=http://YOUR_EC2_PUBLIC_IP
```

Generate a JWT secret example:

```bash
openssl rand -hex 32
```

Save the file. Confirm `.env` is not committed to git (it should be gitignored).

Create the data directory:

```bash
mkdir -p data/memory
```

---

## Step 6 — Build and start

Still in `~/gym-bro`:

```bash
docker compose up -d --build
```

First build can take several minutes (npm + pip).

Check status:

```bash
docker compose ps
docker compose logs -f --tail=80
```

Expect `web` and `api` both **running**. Ctrl+C leaves containers running (only stops the log follow).

Quick API check through nginx:

```bash
curl -s http://127.0.0.1/api/health
```

You should see JSON with `"status"` / health fields.

---

## Step 7 — Smoke test in the browser

1. Open `http://YOUR_EC2_PUBLIC_IP`
2. **Register** with email, password, and the same **Auth key** as `AUTH_KEY`
3. Chat as Guide → create a short plan with an end date
4. Open **Plan** → day list loads
5. **Start workout** (swipe to Workout tracking on phone) → log a set → **End workout**
6. Open **Profile** → change unit → confirm it saves

If register fails with “Invalid auth key”, the server `.env` `AUTH_KEY` doesn’t match what you typed (restart after edits — next section).

---

## Step 8 — Updating the app later

On the server:

```bash
cd ~/gym-bro
git pull          # if using git
docker compose up -d --build
```

After changing **only** `.env`:

```bash
docker compose up -d --force-recreate api
```

---

## Step 9 — Useful commands

```bash
# Logs
docker compose logs -f api
docker compose logs -f web

# Stop
docker compose down

# Stop and remove containers but keep ./data
docker compose down

# Nuclear: remove containers + images (data folder on disk remains unless you delete it)
docker compose down --rmi local
```

Backup DB from your PC:

```powershell
scp -i $env:USERPROFILE\.ssh\gymbro.pem `
  ubuntu@YOUR_EC2_PUBLIC_IP:~/gym-bro/data/gymbro.db `
  .\gymbro-backup.db
```

---

## Troubleshooting

| Symptom | Likely fix |
|---------|------------|
| Site won’t load | Security group missing port **80**; instance stopped; `docker compose ps` shows web exited |
| UI loads, API calls fail | Check `curl http://127.0.0.1/api/health` on server; `docker compose logs api` |
| CORS errors in browser console | Set `CORS_ORIGINS` to exact origin `http://IP` (no path, no trailing slash), recreate api |
| Register “Invalid auth key” | Match `AUTH_KEY` in server `.env`; recreate api |
| Blank page on `/plan` refresh | Fixed by nginx `try_files` in this repo — rebuild `web` if you’re on old image |
| Out of memory on t2.micro | `docker compose logs`; stop other processes; consider t3.small |
| Permission denied on `./data` | `sudo chown -R ubuntu:ubuntu ~/gym-bro/data` |

---

## Optional next (not required for v1)

- **Elastic IP** so the public address doesn’t change on stop/start
- **Domain + HTTPS** (Caddy or nginx + Let’s Encrypt) — then set cookie `Secure` and update `CORS_ORIGINS` to `https://your.domain`
- Restrict SSH to your IP only (already recommended)
- Schedule `scp`/snapshot backups of `~/gym-bro/data`

---

## Checklist

- [ ] EC2 up, SG: 22 (your IP) + 80 (public)
- [ ] Docker + Compose installed; re-logged in for group
- [ ] Code on server under `~/gym-bro`
- [ ] `.env` filled (`JWT_SECRET`, `AUTH_KEY`, LLM keys, `CORS_ORIGINS=http://IP`)
- [ ] `mkdir -p data/memory`
- [ ] `docker compose up -d --build`
- [ ] `curl` health via `/api/health`
- [ ] Browser register + chat + plan + workout smoke
