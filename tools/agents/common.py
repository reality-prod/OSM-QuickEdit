"""Shared helpers for QuickEdit's local A2A agents and MCP server.

Everything here is deliberately dependency-light: Python 3.11+, a2a-sdk, MCP,
Starlette/Uvicorn and httpx. No paid API keys are required.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]

# All agents share one task queue. Each file is one small A2A task envelope.
QUEUE_DIR = Path(
    os.environ.get("QUICKEDIT_QUEUE_DIR", str(ROOT / ".quickedit" / "a2a-queue"))
)
CLAIMS_DIR = Path(
    os.environ.get("QUICKEDIT_CLAIMS_DIR", str(ROOT / ".quickedit" / "a2a-claims"))
)
ARTS_DIR = Path(
    os.environ.get("QUICKEDIT_ARTS_DIR", str(ROOT / ".quickedit" / "a2a-artifacts"))
)
REGISTRY_DIR = Path(
    os.environ.get("QUICKEDIT_REGISTRY_DIR", str(ROOT / ".quickedit" / "a2a-registry"))
)


def ensure_dirs() -> None:
    for d in (QUEUE_DIR, CLAIMS_DIR, ARTS_DIR, REGISTRY_DIR):
        d.mkdir(parents=True, exist_ok=True)


def now() -> float:
    return time.time()


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read_text(rel: str, limit: int = 12000) -> str:
    """Read a repository-relative UTF-8 file with a hard context cap."""
    target = (ROOT / rel).resolve()
    if ROOT not in target.parents:
        raise ValueError(f"refusing path outside repo: {rel}")
    text = target.read_text(encoding="utf-8", errors="replace")
    return text[:limit]


def repo_facts() -> dict[str, Any]:
    facts: dict[str, Any] = {
        "root": str(ROOT),
        "exists": (ROOT / "Summary.md").exists(),
    }
    try:
        proc = subprocess.run(
            ["git", "status", "--short", "branch"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            timeout=5,
        )
        facts["git_status"] = proc.stdout.strip() or "(clean)"
    except Exception as exc:  # pragma: no cover - environment dependent
        facts["git_status"] = f"unavailable: {exc}"
    return facts


def run_verify(timeout: int = 900) -> dict[str, Any]:
    """Run the project's verification suite and cap its output."""
    try:
        proc = subprocess.run(
            ["npm", "run", "verify"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        tail = (proc.stdout + "\n" + proc.stderr)[-12000:]
        return {"ok": proc.returncode == 0, "exit": proc.returncode, "output": tail}
    except Exception as exc:  # pragma: no cover - environment dependent
        return {"ok": False, "exit": None, "output": f"unavailable: {exc}"}


def write_task(task: dict[str, Any]) -> str:
    ensure_dirs()
    task = dict(task)
    task.setdefault("id", f"t-{int(now() * 1000)}-{os.getpid()}")
    task.setdefault("created_at", now())
    task.setdefault("status", "open")
    task.setdefault("attempts", 0)
    task.setdefault("history", [])
    target = QUEUE_DIR / f"{task['id']}.json"
    target.write_text(json.dumps(task, indent=2), encoding="utf-8")
    return task["id"]


def read_task(task_id: str) -> dict[str, Any] | None:
    path = QUEUE_DIR / f"{task_id}.json"
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def all_tasks() -> list[dict[str, Any]]:
    ensure_dirs()
    out = []
    for path in sorted(QUEUE_DIR.glob("*.json")):
        try:
            out.append(json.loads(path.read_text(encoding="utf-8")))
        except json.JSONDecodeError:
            continue
    return out


def update_task(task_id: str, **changes: Any) -> dict[str, Any] | None:
    path = QUEUE_DIR / f"{task_id}.json"
    if not path.exists():
        return None
    task = json.loads(path.read_text(encoding="utf-8"))
    task.update(changes)
    path.write_text(json.dumps(task, indent=2), encoding="utf-8")
    return task


def claim(task_id: str, agent: str, ttl: int = 600) -> bool:
    """Atomic-ish claim using O_CREAT|O_EXCL lock files."""
    ensure_dirs()
    lock = CLAIMS_DIR / f"{task_id}.lock"
    try:
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        existing = lock.read_text(encoding="utf-8")
        data = json.loads(existing) if existing.strip() else {}
        if now() - data.get("at", 0) < ttl:
            return False
        os.unlink(lock)
        return claim(task_id, agent, ttl)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump({"agent": agent, "at": now()}, handle)
    update_task(task_id, status="in_progress", claimed_by=agent)
    return True


def release(task_id: str) -> None:
    lock = CLAIMS_DIR / f"{task_id}.lock"
    if lock.exists():
        lock.unlink(missing_ok=True)


def count_open() -> int:
    return sum(1 for t in all_tasks() if t.get("status") == "open")


def register_agent(name: str, url: str, tags: list[str], description: str = "") -> Path:
    """Publish an Agent Card in the local registry so any agent can join."""
    ensure_dirs()
    path = REGISTRY_DIR / f"{name}.json"
    path.write_text(
        json.dumps(
            {
                "name": name,
                "url": url,
                "tags": tags,
                "description": description,
                "registered_at": now(),
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    return path


def list_agents() -> list[dict[str, Any]]:
    ensure_dirs()
    agents = []
    for path in sorted(REGISTRY_DIR.glob("*.json")):
        try:
            agents.append(json.loads(path.read_text(encoding="utf-8")))
        except json.JSONDecodeError:
            continue
    return agents
