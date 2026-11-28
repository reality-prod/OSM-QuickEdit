"""Capability discovery for QuickEdit's zero-cost agent network.

Capabilities are capability tags advertised in A2A Agent Cards and in the MCP
`list_capabilities` tool. Any human or AI can join by publishing a card with
matching tags; no central registry or payment is needed.
"""

from __future__ import annotations

CAPABILITY_TAGS = {
    "planner": [
        "planning",
        "roadmap",
        "task-decomposition",
        "summary-md",
        "triage",
    ],
    "builder": [
        "code-editing",
        "typescript",
        "rust",
        "git",
        "npm-verify",
    ],
    "reviewer": [
        "code-review",
        "bug-ledger",
        "verification",
        "npm-verify",
        "risk-assessment",
    ],
    "researcher": [
        "web-search",
        "os-api",
        "documentation",
        "dependency-research",
        "source-survey",
    ],
}

# A human or new AI can implement any subset of these and advertise the tags.
ROLE_DESCRIPTIONS = {
    "planner": "Turn one ROADMAP.md item into a small, testable A2A task.",
    "builder": "Implement a task with real file edits in a git worktree.",
    "reviewer": "Check diffs against Summary.md bug ledger and run npm run verify.",
    "researcher": "Fetch docs/web sources and return citable findings, never secrets.",
}

HANDOFF_FIELDS = [
    "id",
    "kind",
    "goal",
    "refs",
    "acceptance",
    "status",
    "artifacts",
    "claimed_by",
    "attempts",
]
