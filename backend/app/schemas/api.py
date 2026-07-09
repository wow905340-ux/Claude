from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class AuthRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str | None = None


class ProjectRead(ProjectCreate):
    id: UUID


class TaskCreate(BaseModel):
    project_id: UUID
    title: str = Field(min_length=1, max_length=240)
    description: str | None = None
    priority: str = "medium"
    status: str = "todo"
    estimate_hours: int = Field(default=2, ge=1, le=80)
    tags: list[str] = Field(default_factory=list)


class TaskPatch(BaseModel):
    title: str | None = None
    description: str | None = None
    priority: str | None = None
    status: str | None = None
    estimate_hours: int | None = Field(default=None, ge=1, le=80)
    tags: list[str] | None = None


class TaskRead(TaskCreate):
    id: UUID


class DecomposeRequest(BaseModel):
    goal: str = Field(min_length=10)


class AISubtask(BaseModel):
    title: str
    description: str
    priority: str
    estimate_hours: int
    tags: list[str]


class DecomposeResponse(BaseModel):
    goal: str
    tasks: list[AISubtask]


class CommandRequest(BaseModel):
    command: str = Field(min_length=3)


class CommandResponse(BaseModel):
    intent: str
    payload: dict[str, str | int | list[str]]


class SearchRequest(BaseModel):
    query: str
    tasks: list[TaskRead]
