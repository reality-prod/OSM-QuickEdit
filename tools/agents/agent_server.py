"""A2A agent endpoints for QuickEdit.

Four thin agents (planner, builder, reviewer, researcher) publish real A2A
Agent Cards and share one task queue via `.quickedit/`. Start one with:

  tools/agents/.venv/bin/python tools/agents/agent_server.py --role builder --port 9102

They work with deterministic offline brains, or with any local OpenAI-compatible
model configured through QUICKEDIT_LLM_BASE_URL / QUICKEDIT_LLM_MODEL.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import uuid
from pathlib import Path
from typing import Any

from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandlerV2
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import a2a_pb2 as pb
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from capabilities import CAPABILITY_TAGS, ROLE_DESCRIPTIONS
from common import (
    ARTS_DIR,
    ROOT,
    all_tasks,
    claim,
    count_open,
    ensure_dirs,
    read_task,
    read_text,
    register_agent,
    release,
    repo_facts,
    run_verify,
    update_task,
    write_task,
)
from llm import think
from web import fetch_url, web_search

PROMPTS = {
    "planner": (
        "You are the QuickEdit planner. Read ROADMAP.md and propose ONE small, "
        "testable task. Reference Summary.md sections. Never claim Alpha is done."
    ),
    "builder": (
        "You are the QuickEdit builder. Produce a proposal artifact only. "
        "Never edit source or push commits without explicit human approval."
    ),
    "reviewer": (
        "You are the QuickEdit reviewer. Check proposals against Summary.md bug "
        "ledger and npm run verify. Report pass/fail with evidence."
    ),
    "researcher": (
        "You are the QuickEdit researcher. Use web results, cite URLs, and keep "
        "notes short enough for a small local model."
    ),
}


def _write_artifact(role: str, payload: dict[str, Any]) -> str:
    ensure_dirs()
    name = f"{role}-{uuid.uuid4().hex[:12]}.json"
    path = ARTS_DIR / name
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return str(path.relative_to(ROOT))


def _relevant_files(goal: str, limit: int = 8) -> list[str]:
    words = [w.lower() for w in goal.split() if len(w) > 4][:12]
    candidates: list[tuple[int, str]] = []
    for base in ("src", "crates", "tests"):
        root = ROOT / base
        if not root.exists():
            continue
        for path in root.rglob("*"):
            if path.suffix not in {".ts", ".rs", ".md"} or not path.is_file():
                continue
            try:
                text = path.read_text(encoding="utf-8", errors="ignore").lower()
            except OSError:
                continue
            score = sum(1 for w in words if w in text)
            if score:
                candidates.append((score, str(path.relative_to(ROOT))))
    candidates.sort(reverse=True)
    return [p for _, p in candidates[:limit]]


def _find_task(prompt: str, statuses: set[str], kinds: set[str] | None = None) -> dict[str, Any] | None:
    task_id = prompt.strip().split()[0] if prompt.strip() else ""
    direct = read_task(task_id) if task_id.startswith("t-") else None
    if direct:
        return direct
    for task in all_tasks():
        if task.get("status") in statuses and (kinds is None or task.get("kind") in kinds):
            return task
    return None


def planner(prompt: str) -> dict[str, str]:
    text = prompt.strip()
    if text.lower().startswith("task:"):
        goal = text[5:].strip()[:2000]
        task_id = write_task(
            {
                "kind": "general",
                "goal": goal,
                "refs": ["Summary.md"],
                "acceptance": "A2A reviewer confirms the task is testable.",
                "created_by": "a2a:planner",
            }
        )
        return {"text": f"Created task {task_id}: {goal}", "artifact": ""}

    roadmap = read_text("ROADMAP.md", 12000)
    pending = [line.strip() for line in roadmap.splitlines() if line.strip().startswith("- [ ]")]
    created: list[str] = []
    for line in pending[:3]:
        goal = line.replace("- [ ]", "", 1).strip()
        if not goal:
            continue
        created.append(
            write_task(
                {
                    "kind": "general",
                    "goal": goal,
                    "refs": ["ROADMAP.md", "Summary.md"],
                    "acceptance": "Small diff plus npm run verify evidence.",
                    "created_by": "a2a:planner",
                }
            )
        )
    if not created:
        return {"text": "No unchecked roadmap items found.", "artifact": ""}
    summary = f"Queued {len(created)} roadmap tasks: {', '.join(created)}"
    llm_summary = asyncio.run(think(PROMPTS["planner"], summary + "\n" + "\n".join(pending[:3])))
    artifact = _write_artifact(
        "planner",
        {"summary": summary, "tasks": created, "llm_note": llm_summary or "(offline planner)"},
    )
    return {"text": summary, "artifact": artifact}


def builder(prompt: str) -> dict[str, str]:
    task = _find_task(prompt, {"open", "needs-work", "proposal"}, {"build", "general", "research"})
    if not task:
        return {"text": "No claimable task in the A2A queue.", "artifact": ""}
    task_id = str(task["id"])
    if not claim(task_id, "builder"):
        return {"text": f"Task {task_id} is already claimed.", "artifact": ""}
    try:
        goal = str(task.get("goal", ""))
        files = _relevant_files(goal)
        evidence = {
            "goal": goal,
            "refs": task.get("refs", []),
            "candidate_files": files,
            "repo": repo_facts(),
            "snippets": {f: read_text(f, 1500) for f in files[:3]},
        }
        llm_note = asyncio.run(
            think(
                PROMPTS["builder"],
                json.dumps({"goal": goal, "files": files, "roadmap": evidence["snippets"]}),
            )
        )
        proposal = {
            "task_id": task_id,
            "status": "proposal",
            "plan": llm_note or "Offline proposal: inspect the candidate files, make the smallest testable change, add tests, then run npm run verify.",
            "evidence": evidence,
            "human_gate": "No source files were modified. A human must approve any patch before apply/commit/push.",
        }
        artifact = _write_artifact("builder", proposal)
        update_task(
            task_id,
            status="proposal",
            artifacts=[artifact],
            history=list(task.get("history", [])) + [{"agent": "builder", "artifact": artifact}],
        )
        return {"text": f"Proposal for {task_id}: {artifact}", "artifact": artifact}
    finally:
        release(task_id)


def reviewer(prompt: str) -> dict[str, str]:
    task = _find_task(prompt, {"proposal", "review"})
    if not task:
        return {"text": "No proposal awaiting review.", "artifact": ""}
    task_id = str(task["id"])
    verify = run_verify()
    ledger = read_text("Summary.md", 24000)
    risk_terms = [t for t in ("OAuth", "diffResult", "osmChange", "WASM", "imagery") if t.lower() in ledger.lower()]
    result = {
        "task_id": task_id,
        "verify_ok": verify["ok"],
        "verify_tail": verify["output"][-4000:],
        "ledger_terms": risk_terms,
        "verdict": "reviewed" if verify["ok"] else "needs-work",
    }
    llm_note = asyncio.run(think(PROMPTS["reviewer"], json.dumps(result)[:6000]))
    result["llm_note"] = llm_note or "(offline reviewer: evidence-based verdict only)"
    artifact = _write_artifact("reviewer", result)
    update_task(
        task_id,
        status=result["verdict"],
        review=artifact,
        history=list(task.get("history", [])) + [{"agent": "reviewer", "artifact": artifact}],
    )
    if result["verdict"] == "needs-work" and int(task.get("attempts", 0)) < 3:
        write_task(
            {
                "kind": "build",
                "goal": f"Fix verification failure from {task_id}: {verify['output'][-500:]}",
                "refs": [artifact, str(task.get("goal", ""))],
                "acceptance": "npm run verify passes.",
                "created_by": "a2a:reviewer",
                "parent": task_id,
            }
        )
    return {"text": f"Review {task_id}: {result['verdict']} ({artifact})", "artifact": artifact}


def researcher(prompt: str) -> dict[str, str]:
    query = prompt.strip()
    if query.lower().startswith("search:"):
        query = query[7:].strip()
    if not query:
        query = "OpenStreetMap OSM API v0.6 changeset upload documentation"
    hits = web_search(query, 5)
    fetched = [{"url": h["url"], "text": fetch_url(h["url"], 3000)} for h in hits[:2]]
    note = asyncio.run(think(PROMPTS["researcher"], json.dumps({"query": query, "hits": hits, "fetched": fetched})))
    result = {
        "query": query,
        "hits": hits,
        "fetched": fetched,
        "note": note or "(offline researcher: source snippets only, verify claims yourself)",
    }
    artifact = _write_artifact("researcher", result)
    return {"text": f"Found {len(hits)} sources for '{query}': {artifact}", "artifact": artifact}


BRAINS = {
    "planner": planner,
    "builder": builder,
    "reviewer": reviewer,
    "researcher": researcher,
}


class QuickEditExecutor(AgentExecutor):
    def __init__(self, role: str) -> None:
        self.role = role

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task_id = context.task_id or ""
        context_id = context.context_id or ""
        await event_queue.enqueue_event(
            pb.Task(
                id=task_id,
                context_id=context_id,
                status=pb.TaskStatus(state=pb.TaskState.TASK_STATE_SUBMITTED),
            )
        )
        await event_queue.enqueue_event(
            pb.TaskStatusUpdateEvent(
                task_id=task_id,
                context_id=context_id,
                status=pb.TaskStatus(state=pb.TaskState.TASK_STATE_WORKING),
            )
        )
        try:
            result = await asyncio.to_thread(BRAINS[self.role], context.get_user_input())
            state = pb.TaskState.TASK_STATE_COMPLETED
        except Exception as exc:  # surface failures over A2A, never crash the server
            result = {"text": f"{self.role} failed: {exc}", "artifact": ""}
            state = pb.TaskState.TASK_STATE_FAILED
        message = pb.Message(
            message_id=str(uuid.uuid4()),
            task_id=task_id,
            context_id=context_id,
            role=pb.Role.ROLE_AGENT,
            parts=[pb.Part(text=result["text"])],
        )
        await event_queue.enqueue_event(
            pb.TaskStatusUpdateEvent(
                task_id=task_id,
                context_id=context_id,
                status=pb.TaskStatus(state=state, message=message),
            )
        )
        if result.get("artifact"):
            await event_queue.enqueue_event(
                pb.TaskArtifactUpdateEvent(
                    task_id=task_id,
                    context_id=context_id,
                    artifact=pb.Artifact(
                        artifact_id=str(uuid.uuid4()),
                        name=f"{self.role}-result",
                        parts=[pb.Part(text=json.dumps(result))],
                    ),
                    last_chunk=True,
                )
            )

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        await event_queue.enqueue_event(
            pb.TaskStatusUpdateEvent(
                task_id=context.task_id or "",
                context_id=context.context_id or "",
                status=pb.TaskStatus(state=pb.TaskState.TASK_STATE_CANCELED),
            )
        )


def build_card(role: str, port: int) -> pb.AgentCard:
    url = os.environ.get("QUICKEDIT_AGENT_URL", f"http://127.0.0.1:{port}")
    card = pb.AgentCard(
        name=f"QuickEdit {role.title()}",
        description=ROLE_DESCRIPTIONS[role],
        version="0.1.0",
        documentation_url="https://github.com/reality-prod/OSM-QuickEdit/blob/main/tools/agents/README.md",
        capabilities=pb.AgentCapabilities(streaming=False, push_notifications=False),
        default_input_modes=["text/plain"],
        default_output_modes=["application/json"],
        provider=pb.AgentProvider(organization="QuickEdit", url="https://github.com/reality-prod/OSM-QuickEdit"),
    )
    card.supported_interfaces.append(
        pb.AgentInterface(url=f"{url}/a2a", protocol_binding="JSONRPC", protocol_version="1.0.0")
    )
    card.skills.append(
        pb.AgentSkill(
            id=role,
            name=f"{role.title()} agent",
            description=ROLE_DESCRIPTIONS[role],
            tags=CAPABILITY_TAGS[role],
            examples=[f"{role}: analyze Summary.md and report findings"],
            input_modes=["text/plain"],
            output_modes=["application/json"],
        )
    )
    return card


def build_app(role: str, port: int) -> Starlette:
    ensure_dirs()
    card = build_card(role, port)
    handler = DefaultRequestHandlerV2(
        agent_executor=QuickEditExecutor(role),
        task_store=InMemoryTaskStore(),
        agent_card=card,
    )
    routes = [
        *create_agent_card_routes(card),
        *create_jsonrpc_routes(handler, "/a2a"),
        Route("/health", lambda request: JSONResponse({"role": role, "ok": True})),
    ]
    return Starlette(routes=routes)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--role", choices=sorted(BRAINS), required=True)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--host", default="127.0.0.1")
    args = parser.parse_args()
    import uvicorn

    ensure_dirs()
    if args.host in {"127.0.0.1", "localhost"}:
        register_agent(
            args.role,
            f"http://{args.host}:{args.port}",
            CAPABILITY_TAGS[args.role],
            ROLE_DESCRIPTIONS[args.role],
        )
    uvicorn.run(build_app(args.role, args.port), host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
