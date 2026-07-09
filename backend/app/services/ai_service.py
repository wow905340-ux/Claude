from __future__ import annotations

from dataclasses import dataclass

from app.schemas.api import AISubtask, CommandResponse, DecomposeResponse, TaskRead


@dataclass(frozen=True)
class AIService:
    """Deterministic AI facade that can be replaced by an LLM-backed client."""

    def decompose_goal(self, goal: str) -> DecomposeResponse:
        phases = [
            ("Discovery", "Clarify users, constraints, success metrics, and risks.", "high", ["Planning"]),
            ("UX and visual direction", "Draft main flows, wireframes, and enterprise cyberpunk UI tokens.", "medium", ["Design"]),
            ("Backend foundation", "Create data models, API contracts, auth, and persistence boundaries.", "critical", ["Backend"]),
            ("Frontend workspace", "Build dashboard, kanban board, command bar, and analytics shell.", "high", ["Frontend"]),
            ("AI automation", "Connect decomposition, tagging, command parsing, and smart-search workflows.", "critical", ["AI", "Backend"]),
            ("Quality gate", "Add tests, Docker images, CI checks, and release documentation.", "high", ["DevOps", "Testing"]),
        ]
        return DecomposeResponse(
            goal=goal,
            tasks=[
                AISubtask(
                    title=f"{title}: {goal[:64]}",
                    description=description,
                    priority=priority,
                    estimate_hours=4 + index,
                    tags=tags,
                )
                for index, (title, description, priority, tags) in enumerate(phases)
            ],
        )

    def classify_tags(self, text: str) -> list[str]:
        lowered = text.lower()
        mapping = {
            "Frontend": ["ui", "react", "page", "button", "css"],
            "Backend": ["api", "database", "auth", "server", "endpoint"],
            "Design": ["layout", "brand", "wireframe", "visual"],
            "Bug": ["bug", "fix", "error", "issue", "broken"],
        }
        tags = [tag for tag, words in mapping.items() if any(word in lowered for word in words)]
        return tags or ["Planning"]

    def parse_command(self, command: str) -> CommandResponse:
        lowered = command.lower()
        priority = "high" if "high" in lowered or "высок" in lowered else "medium"
        intent = "create_task" if "add" in lowered or "добав" in lowered else "search"
        return CommandResponse(
            intent=intent,
            payload={"title": command, "priority": priority, "tags": self.classify_tags(command)},
        )

    def smart_search(self, query: str, tasks: list[TaskRead]) -> list[TaskRead]:
        tokens = {token.strip().lower() for token in query.split() if len(token.strip()) > 2}
        if not tokens:
            return tasks
        scored: list[tuple[int, TaskRead]] = []
        for task in tasks:
            haystack = " ".join([task.title, task.description or "", task.priority, task.status, *task.tags]).lower()
            score = sum(1 for token in tokens if token in haystack)
            if score:
                scored.append((score, task))
        return [task for _, task in sorted(scored, key=lambda item: item[0], reverse=True)]
