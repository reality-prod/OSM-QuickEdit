"""Self-maintaining A2A loop for QuickEdit.

The loop never edits application source or pushes commits. It coordinates agents
through real A2A messages, keeps a shared queue, and writes reviewable artifacts.
Any person or AI can join by registering an Agent Card (see README.md).

Run one cycle:  python tools/agents/orchestrator.py --once
Run forever:    python tools/agents/orchestrator.py --interval 60
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import time
import uuid
from typing import Any

from a2a.client import ClientConfig, create_client
from a2a.types import a2a_pb2 as pb

from capabilities import CAPABILITY_TAGS
from common import (
    ARTS_DIR,
    all_tasks,
    count_open,
    ensure_dirs,
    list_agents,
    update_task,
    write_task,
)
DEFAULT_PORTS = {"planner": 9211, "builder": 9212, "reviewer": 9213, "researcher": 9214}


def _agent_candidates(role: str) -> list[str]:
    tags = set(CAPABILITY_TAGS[role])
    agents = list_agents()
    named = [a for a in agents if a.get("name", "").startswith(role)]
    named_names = {a.get("name") for a in named}
    by_tag = [
        str(a["url"])
        for a in agents
        if a.get("name") not in named_names and tags.intersection(a.get("tags", []))
    ]
    urls = [str(a["url"]) for a in named] + by_tag
    port = int(os.environ.get(f"QUICKEDIT_{role.upper()}_PORT", DEFAULT_PORTS[role]))
    urls.append(f"http://127.0.0.1:{port}")
    # Deterministic and de-duplicated; registered agents get first chance.
    return list(dict.fromkeys(urls))


async def _a2a_send(url: str, prompt: str) -> dict[str, Any]:
    client = await create_client(url, ClientConfig(streaming=False))
    try:
        request = pb.SendMessageRequest(
            message=pb.Message(
                message_id=str(uuid.uuid4()),
                role=pb.Role.ROLE_USER,
                parts=[pb.Part(text=prompt)],
            )
        )
        texts: list[str] = []
        artifacts: list[str] = []
        async for response in client.send_message(request):
            kind = response.WhichOneof("payload")
            if kind == "task" and response.task.status.message:
                texts.extend(p.text for p in response.task.status.message.parts if p.text)
            elif kind == "status_update" and response.status_update.status.message:
                texts.extend(p.text for p in response.status_update.status.message.parts if p.text)
            elif kind == "artifact_update":
                artifacts.append(str(response.artifact_update.artifact)[:2000])
        return {"url": url, "text": " | ".join(texts)[:4000], "artifacts": artifacts}
    except Exception as exc:
        return {"url": url, "error": str(exc)[:1000]}
    finally:
        await client.close()


async def _delegate(role: str, prompt: str, cycle: list[dict[str, Any]]) -> None:
    for url in _agent_candidates(role):
        result = await _a2a_send(url, prompt)
        result["role"] = role
        result["prompt"] = prompt[:1000]
        cycle.append(result)
        if "error" not in result:
            return


async def run_cycle() -> dict[str, Any]:
    ensure_dirs()
    started = time.time()
    cycle: list[dict[str, Any]] = []
    tasks = all_tasks()

    if not tasks:
        await _delegate("planner", "plan from ROADMAP.md", cycle)

    for task in all_tasks():
        if task.get("status") != "open":
            continue
        kind = str(task.get("kind", "general"))
        prompt = f"{task['id']} {task.get('goal', '')}"
        if kind == "research":
            await _delegate("researcher", f"search: {task.get('goal', '')}", cycle)
            update_task(task["id"], status="research-done", attempts=int(task.get("attempts", 0)) + 1)
        elif kind in {"build", "general", "plan"}:
            await _delegate("builder", prompt, cycle)

    for task in all_tasks():
        if task.get("status") in {"proposal", "review"}:
            await _delegate("reviewer", str(task["id"]), cycle)

    tasks = all_tasks()
    report = {
        "at": time.time(),
        "duration_s": round(time.time() - started, 2),
        "open": count_open(),
        "statuses": {
            state: sum(1 for t in tasks if t.get("status") == state)
            for state in sorted({str(t.get("status")) for t in tasks})
        },
        "agents": list_agents(),
        "delegations": cycle,
        "safety": "No source edits, commits or pushes. Human approves all patches.",
    }
    ARTS_DIR.mkdir(parents=True, exist_ok=True)
    path = ARTS_DIR / f"cycle-{int(time.time())}.json"
    path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    report["report"] = str(path.relative_to(ARTS_DIR.parent.parent))
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true", help="run one cycle and exit")
    parser.add_argument("--interval", type=int, default=int(os.environ.get("QUICKEDIT_LOOP_INTERVAL", "60")))
    parser.add_argument("--max-cycles", type=int, default=0, help="0 means unlimited")
    args = parser.parse_args()
    cycle_no = 0
    while True:
        cycle_no += 1
        report = asyncio.run(run_cycle())
        print(
            f"[quickedit a2a] cycle {cycle_no}: open={report['open']} "
            f"statuses={report['statuses']} report={report['report']}",
            flush=True,
        )
        if args.once or (args.max_cycles and cycle_no >= args.max_cycles):
            break
        time.sleep(max(5, args.interval))


if __name__ == "__main__":
    main()
