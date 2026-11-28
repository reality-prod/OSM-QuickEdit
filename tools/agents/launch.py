"""Launch and supervise the complete zero-cost QuickEdit agent network.

Starts: MCP server (9275), four A2A agents (9211-9214), and the orchestrator
loop. Waits for agent health before delegating and restarts crashed children.
Everything runs locally; no API keys or paid models are required. Ctrl-C stops it.
"""

from __future__ import annotations

import argparse
import os
import signal
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LOG_DIR = ROOT / ".quickedit" / "logs"

PORTS = {"planner": 9211, "builder": 9212, "reviewer": 9213, "researcher": 9214}


def healthy(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=1) as resp:
            return resp.status == 200
    except Exception:
        return False


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mcp-port", type=int, default=int(os.environ.get("QUICKEDIT_MCP_PORT", "9275")))
    parser.add_argument("--interval", type=int, default=int(os.environ.get("QUICKEDIT_LOOP_INTERVAL", "60")))
    parser.add_argument("--no-orchestrator", action="store_true")
    args = parser.parse_args()

    LOG_DIR.mkdir(parents=True, exist_ok=True)
    python = sys.executable
    specs: dict[str, tuple[str, list[str]]] = {}
    processes: dict[str, subprocess.Popen] = {}
    logs: dict[str, object] = {}

    def start(name: str, script: str, extra: list[str], append: bool = False) -> None:
        specs[name] = (script, extra)
        log = (LOG_DIR / f"{name}.log").open("a" if append else "w", encoding="utf-8")
        logs[name] = log
        proc = subprocess.Popen(
            [python, str(HERE / script), *extra],
            cwd=ROOT,
            stdout=log,
            stderr=subprocess.STDOUT,
        )
        processes[name] = proc
        print(f"[quickedit] started {name} (pid {proc.pid}) -> {LOG_DIR / (name + '.log')}", flush=True)

    try:
        start("mcp", "mcp_server.py", ["--http", str(args.mcp_port)])
        for role, port in PORTS.items():
            start(role, "agent_server.py", ["--role", role, "--port", str(port)])

        deadline = time.time() + 30
        while time.time() < deadline and not all(healthy(port) for port in PORTS.values()):
            time.sleep(0.5)
        if not all(healthy(port) for port in PORTS.values()):
            print("[quickedit] WARNING: some A2A agents did not become healthy", file=sys.stderr, flush=True)

        if not args.no_orchestrator:
            start("orchestrator", "orchestrator.py", ["--interval", str(args.interval)])
        print("[quickedit] network is up. Ctrl-C to stop. Logs: .quickedit/logs/", flush=True)

        while True:
            for name, proc in list(processes.items()):
                if proc.poll() is not None:
                    print(
                        f"[quickedit] {name} exited ({proc.returncode}); restarting",
                        file=sys.stderr,
                        flush=True,
                    )
                    script, extra = specs[name]
                    start(name, script, extra, append=True)
            time.sleep(5)
    except KeyboardInterrupt:
        print("\n[quickedit] stopping network...")
    finally:
        for proc in processes.values():
            if proc.poll() is None:
                proc.send_signal(signal.SIGTERM)
        for proc in processes.values():
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
        for log in logs.values():
            log.close()


if __name__ == "__main__":
    main()
