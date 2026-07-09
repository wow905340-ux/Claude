from uuid import uuid4

from app.schemas.api import TaskRead
from app.services.ai_service import AIService


def test_decompose_goal_returns_prioritized_subtasks() -> None:
    result = AIService().decompose_goal("Launch a landing page for selling courses")

    assert len(result.tasks) == 6
    assert {task.priority for task in result.tasks} >= {"critical", "high"}


def test_smart_search_matches_tags_and_text() -> None:
    project_id = uuid4()
    task = TaskRead(
        id=uuid4(),
        project_id=project_id,
        title="Fix auth bug",
        description="JWT login fails",
        priority="high",
        status="todo",
        estimate_hours=2,
        tags=["Backend", "Bug"],
    )

    assert AIService().smart_search("login backend", [task]) == [task]
