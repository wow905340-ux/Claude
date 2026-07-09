# AI Task Commander Architecture

AI Task Commander is a full-stack SaaS task tracker with an AI-assisted workflow layer. The repo is organized as a lightweight monorepo with independent frontend and backend applications.

## System Overview

- **Frontend:** React + TypeScript + Vite + Tailwind CSS.
- **Backend:** FastAPI + SQLAlchemy async models + JWT-ready auth scaffolding.
- **Data stores:** PostgreSQL for durable entities and Redis for cache/search acceleration.
- **AI layer:** `AIService` decomposes goals, tags tasks, and performs semantic-style search using deterministic local heuristics by default, with a clean seam for replacing it with an LLM provider.

## Domains

- `User`: account identity and authentication metadata.
- `Project`: workspace for grouped tasks.
- `Task`: kanban card with status, priority, tags, and estimates.
- `AISuggestion`: persisted AI output attached to a project/user.
- `Log`: auditable application event.

## API Modules

- `POST /api/auth/`: returns a development JWT-compatible token response.
- `GET /api/projects/`, `POST /api/projects/`: list and create projects.
- `GET /api/tasks/`, `POST /api/tasks/`, `PATCH /api/tasks/{task_id}`: task CRUD operations.
- `POST /api/ai/decompose`: converts a high-level goal into prioritized subtasks.
- `POST /api/ai/command`: parses command-bar text into an executable UI/API intent.
- `POST /api/ai/search`: smart task search over title, description, status, priority, and tags.

## Local Development

1. Copy `.env.example` to `.env`.
2. Start dependencies with `docker compose up postgres redis`.
3. Run the backend from `backend/` with `uvicorn app.main:app --reload`.
4. Run the frontend from `frontend/` with `npm run dev`.

## Production Notes

- Replace the development auth implementation with real password hashing, refresh tokens, and user lookup.
- Configure CORS origins explicitly through environment variables.
- Swap `HeuristicLLMClient` with a provider-backed implementation in `backend/app/services/ai_service.py`.
- Add migrations with Alembic once the first production schema is frozen.
