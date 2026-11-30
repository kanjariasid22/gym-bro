# GymBro

One chat. Two modes (**Guide** plans, **Trainer** logs). Shared workout ledger + long-term agent memory.

## Source of truth

**[`GymBro - Project Description.md`](./GymBro%20-%20Project%20Description.md)** — product scope, locked decisions, build slices.

## Architecture (local)

| Layer | Role |
|-------|------|
| **SQLite** | System of record — users, programs, sessions, set_logs, chat_messages |
| **LLM** | Gemini for Guide/Trainer/chat/canonicalize; Groq only for Cognis fact extraction |
| **Memory** | Cognis when `GEMINI_API_KEY` is set (Gemini embeddings + Groq extraction); otherwise local store under `MEMORY_DATA_DIR` |
| **LangGraph-shaped router** | Hard session state beats intent → Guide or Trainer |

## Layout

| Path | Role |
|------|------|
| `backend/` | FastAPI + agents + SQLite + memory |
| `frontend/` | Vite + React + TypeScript SPA |
| `docker-compose.yml` | Production: nginx SPA + `/api` → FastAPI |
| [`DEPLOY.md`](./DEPLOY.md) | Step-by-step EC2 + Docker deploy |

## Local run

```bash
cp .env.example .env
# set JWT_SECRET, AUTH_KEY (signup gate), GEMINI_API_KEY (app LLM), and GROQ_API_KEY (Cognis extraction)
# App chat/agents use Gemini; Cognis embeddings use Gemini; Cognis extraction uses Groq

# API
cd backend
python -m venv .venv
.\.venv\Scripts\activate          # Windows
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# UI (other terminal)
cd frontend
npm install
npm run dev
```

- App: http://localhost:5173  
- API docs: http://localhost:8000/docs  
- Health: http://localhost:8000/health (`groq_configured`, `memory_backend`)

## Walk the full loop

1. Register / log in.
2. In chat (Guide): share **goals** + **plan end date**, or paste a plan. Guide may call `upsert_program`.
3. Open **Plan** to view/edit the active plan (save archives the previous version). **Plan history** lists archived plans (read-only).
4. Click **Start workout** (or ask in chat). Mode chip → **Trainer · live**.
5. Log sets in chat (`lat pd 3x10 @ 50kg`) and/or use the session strip form.
6. Click **End workout** (or ask Trainer to complete) → summary → memory → Guide follow-up.
7. Open **History** (workouts) → session table → edit/delete a set.
8. Use **Load earlier** to paginate chat.

**Cancel** closes the session without the full Guide handoff.

## Deploy (EC2)

Production layout: nginx on port **80** serves the SPA and proxies `/api/` to FastAPI. Data stays in `./data` on the host.

```bash
cp .env.example .env   # set secrets + CORS_ORIGINS=http://YOUR_EC2_IP
mkdir -p data/memory
docker compose up -d --build
```

Full walkthrough (AWS security group, SSH, `.env`, smoke tests): **[`DEPLOY.md`](./DEPLOY.md)**.

## Memory vs DB

- Exact lifts, edits, session status → **SQLite**
- Goals, preferences, workout narratives for next planning → **memory layer**
