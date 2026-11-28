"""QuickEdit MCP server (stdio + Streamable HTTP).

Exposes a tiny, read-mostly surface: repository knowledge, task queue and
verification. Connect it to me (OpenCode), Claude Code, ChatGPT desktop/API or
any MCP client. Run: python tools/agents/mcp_server.py [--http 8765]
"""

from __future__ import annotations

import argparse
import os
import sys
from typing import Any

from mcp.server.fastmcp import FastMCP

from common import (
    ROOT,
    all_tasks,
    count_open,
    ensure_dirs,
    list_agents,
    register_agent,
    read_text,
    repo_facts,
    run_verify,
    write_task,
)
from web import fetch_url, web_search

mcp = FastMCP("quickedit")

ALLOWED_DOCS = {
    "summary": "Summary.md",
    "roadmap": "ROADMAP.md",
    "readme": "README.md",
    "architecture": "ARCHITECTURE.md",
    "imagery": "IMAGERY.md",
    "agents": "AGENTS.md",
    "claude": "CLAUDE.md",
}


@mcp.tool()
def list_capabilities() -> dict[str, Any]:
    """List capability tags any human or AI agent can advertise to join."""
    from capabilities import CAPABILITY_TAGS, ROLE_DESCRIPTIONS

    return {"roles": ROLE_DESCRIPTIONS, "tags": CAPABILITY_TAGS}


@mcp.tool()
def quickedit_summary() -> str:
    """Canonical knowledge base: status, decisions, bug ledger and gaps."""
    return read_text("Summary.md", 24000)


@mcp.tool()
def quickedit_roadmap() -> str:
    """Authoritative stage checkboxes and remaining work."""
    return read_text("ROADMAP.md", 12000)


@mcp.tool()
def quickedit_doc(name: str) -> str:
    """Read a specific repository doc (summary/roadmap/readme/architecture etc.)."""
    rel = ALLOWED_DOCS.get(name.lower())
    if not rel:
        return f"unknown doc '{name}'. Choose from: {', '.join(sorted(ALLOWED_DOCS))}"
    return read_text(rel, 16000)


@mcp.tool()
def repo_status() -> dict[str, Any]:
    """Git status and repository presence, cheap enough to call often."""
    return repo_facts()


@mcp.tool()
def agent_task_list(status: str | None = None) -> list[dict[str, Any]]:
    """List A2A tasks in the shared queue, optionally filtered by status."""
    tasks = all_tasks()
    if status:
        tasks = [t for t in tasks if t.get("status") == status]
    return [
        {
            "id": t.get("id"),
            "kind": t.get("kind"),
            "goal": t.get("goal"),
            "status": t.get("status"),
            "claimed_by": t.get("claimed_by"),
            "attempts": t.get("attempts", 0),
        }
        for t in tasks
    ]


@mcp.tool()
def agent_task_create(
    goal: str,
    kind: str = "general",
    refs: list[str] | None = None,
    acceptance: str = "",
    created_by: str = "human",
) -> dict[str, Any]:
    """Create a small task for the A2A network. Keep goals testable."""
    if not goal.strip() or len(goal) > 2000:
        raise ValueError("goal must be 1-2000 characters")
    task_id = write_task(
        {
            "kind": kind,
            "goal": goal.strip(),
            "refs": refs or [],
            "acceptance": acceptance,
            "created_by": created_by,
        }
    )
    return {"id": task_id, "open_tasks": count_open()}


@mcp.tool()
def verify_project() -> dict[str, Any]:
    """Run `npm run verify` (typecheck + tests + build). Read-only on sources."""
    return run_verify()


@mcp.tool()
def agent_registry() -> list[dict[str, Any]]:
    """List Agent Cards in the local registry; new agents join by publishing one."""
    return list_agents()


@mcp.tool()
def agent_join(name: str, url: str, tags: list[str], description: str = "") -> dict[str, Any]:
    """Register any human/AI A2A agent so the orchestrator can delegate to it."""
    path = register_agent(name, url, tags, description)
    return {"registered": name, "card": str(path)}


@mcp.tool()
def search_web(query: str, limit: int = 5) -> list[dict[str, str]]:
    """Key-free web search for docs/research. Returns short title/url/snippet."""
    return web_search(query, max(1, min(limit, 10)))


@mcp.tool()
def fetch_webpage(url: str, limit: int = 12000) -> str:
    """Fetch a public URL as capped plain text for citation-based research."""
    return fetch_url(url, max(500, min(limit, 24000)))


@mcp.resource("quickedit://summary")
def summary_resource() -> str:
    return read_text("Summary.md", 24000)


@mcp.resource("quickedit://roadmap")
def roadmap_resource() -> str:
    return read_text("ROADMAP.md", 12000)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--http", type=int, default=0, help="serve Streamable HTTP on this port")
    parser.add_argument("--host", default="127.0.0.1")
    args = parser.parse_args()
    ensure_dirs()
    if args.http:
        mcp.settings.host = args.host
        mcp.settings.port = args.http
        mcp.run(transport="streamable-http")
    else:
        mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
