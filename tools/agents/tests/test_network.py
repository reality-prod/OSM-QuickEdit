"""Offline tests for the zero-cost agent network.

Run: tools/agents/.venv/bin/python -m unittest discover -s tools/agents/tests -v
"""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))

_TMP = tempfile.TemporaryDirectory()
os.environ["QUICKEDIT_QUEUE_DIR"] = str(Path(_TMP.name) / "queue")
os.environ["QUICKEDIT_CLAIMS_DIR"] = str(Path(_TMP.name) / "claims")
os.environ["QUICKEDIT_ARTS_DIR"] = str(Path(_TMP.name) / "arts")
os.environ["QUICKEDIT_REGISTRY_DIR"] = str(Path(_TMP.name) / "registry")

from agent_server import build_app, build_card  # noqa: E402
from capabilities import CAPABILITY_TAGS  # noqa: E402
from common import all_tasks, claim, read_task, register_agent, list_agents, release, update_task, write_task  # noqa: E402
from orchestrator import DEFAULT_PORTS, _agent_candidates  # noqa: E402
from web import _strip, fetch_url  # noqa: E402


class QueueTest(unittest.TestCase):
    def test_task_lifecycle_and_claims(self) -> None:
        task_id = write_task({"kind": "build", "goal": "Add a tiny test", "refs": []})
        self.assertIsNotNone(read_task(task_id))
        self.assertTrue(claim(task_id, "builder"))
        self.assertFalse(claim(task_id, "reviewer"))
        update_task(task_id, status="proposal")
        release(task_id)
        self.assertEqual(read_task(task_id)["status"], "proposal")
        self.assertTrue(any(t["id"] == task_id for t in all_tasks()))

    def test_registry(self) -> None:
        register_agent("test-agent", "http://127.0.0.1:9999", CAPABILITY_TAGS["researcher"])
        agents = list_agents()
        self.assertTrue(any(a["name"] == "test-agent" for a in agents))


class AgentTest(unittest.TestCase):
    def test_agent_cards_publish_capabilities(self) -> None:
        for role, port in DEFAULT_PORTS.items():
            card = build_card(role, port)
            self.assertEqual(card.name, f"QuickEdit {role.title()}")
            self.assertEqual(card.skills[0].id, role)
            self.assertTrue(card.supported_interfaces[0].url.endswith("/a2a"))
            self.assertEqual(set(card.skills[0].tags), set(CAPABILITY_TAGS[role]))

    def test_app_has_a2a_routes(self) -> None:
        app = build_app("planner", 9191)
        paths = {getattr(route, "path", "") for route in app.routes}
        self.assertIn("/.well-known/agent-card.json", paths)
        self.assertIn("/a2a", paths)
        self.assertIn("/health", paths)

    def test_orchestrator_routes_registered_agents_first(self) -> None:
        register_agent("test-agent", "http://127.0.0.1:9999", CAPABILITY_TAGS["researcher"])
        urls = _agent_candidates("researcher")
        self.assertEqual(urls[0], "http://127.0.0.1:9999")
        self.assertEqual(urls[-1], f"http://127.0.0.1:{DEFAULT_PORTS['researcher']}")


class WebTest(unittest.TestCase):
    def test_strip_html(self) -> None:
        self.assertEqual(_strip("<b>Hello</b> &amp; <i>world</i>", 40), "Hello & world")

    def test_fetch_refuses_non_http(self) -> None:
        self.assertIn("refused", fetch_url("file:///etc/passwd"))


if __name__ == "__main__":
    unittest.main()
