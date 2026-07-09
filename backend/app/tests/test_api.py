from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_project_task_and_ai_flow() -> None:
    auth = client.post("/api/auth/", json={"email": "lead@example.com", "password": "supersecret"})
    assert auth.status_code == 200
    assert auth.json()["access_token"]

    project = client.post("/api/projects/", json={"name": "Launch", "description": "Course landing"})
    assert project.status_code == 201
    project_id = project.json()["id"]

    task = client.post("/api/tasks/", json={"project_id": project_id, "title": "Build hero", "tags": ["Frontend"]})
    assert task.status_code == 201

    ai = client.post("/api/ai/decompose", json={"goal": "Launch a landing page for selling courses"})
    assert ai.status_code == 200
    assert len(ai.json()["tasks"]) >= 5
