from uuid import UUID, uuid4

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from jose import jwt

from app.core.config import settings
from app.schemas.api import (
    AuthRequest,
    AuthResponse,
    CommandRequest,
    CommandResponse,
    DecomposeRequest,
    DecomposeResponse,
    ProjectCreate,
    ProjectRead,
    SearchRequest,
    TaskCreate,
    TaskPatch,
    TaskRead,
)
from app.services.ai_service import AIService

app = FastAPI(title="AI Task Commander API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ai_service = AIService()
projects: dict[UUID, ProjectRead] = {}
tasks: dict[UUID, TaskRead] = {}


@app.post("/api/auth/", response_model=AuthResponse)
def auth(payload: AuthRequest) -> AuthResponse:
    token = jwt.encode({"sub": payload.email}, settings.jwt_secret, algorithm="HS256")
    return AuthResponse(access_token=token)


@app.get("/api/projects/", response_model=list[ProjectRead])
def list_projects() -> list[ProjectRead]:
    return list(projects.values())


@app.post("/api/projects/", response_model=ProjectRead, status_code=201)
def create_project(payload: ProjectCreate) -> ProjectRead:
    project = ProjectRead(id=uuid4(), **payload.model_dump())
    projects[project.id] = project
    return project


@app.get("/api/tasks/", response_model=list[TaskRead])
def list_tasks() -> list[TaskRead]:
    return list(tasks.values())


@app.post("/api/tasks/", response_model=TaskRead, status_code=201)
def create_task(payload: TaskCreate) -> TaskRead:
    if payload.project_id not in projects:
        raise HTTPException(status_code=404, detail="Project not found")
    task = TaskRead(id=uuid4(), **payload.model_dump())
    tasks[task.id] = task
    return task


@app.patch("/api/tasks/{task_id}", response_model=TaskRead)
def patch_task(task_id: UUID, payload: TaskPatch) -> TaskRead:
    existing = tasks.get(task_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Task not found")
    updated = existing.model_copy(update=payload.model_dump(exclude_unset=True))
    tasks[task_id] = updated
    return updated


@app.post("/api/ai/decompose", response_model=DecomposeResponse)
def decompose(payload: DecomposeRequest) -> DecomposeResponse:
    return ai_service.decompose_goal(payload.goal)


@app.post("/api/ai/command", response_model=CommandResponse)
def command(payload: CommandRequest) -> CommandResponse:
    return ai_service.parse_command(payload.command)


@app.post("/api/ai/search", response_model=list[TaskRead])
def smart_search(payload: SearchRequest) -> list[TaskRead]:
    return ai_service.smart_search(payload.query, payload.tasks)
