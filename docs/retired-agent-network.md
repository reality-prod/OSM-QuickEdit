# Archived: local A2A/MCP agent network

> **Retired.** This subsystem has been removed from QuickEdit. The setup commands,
> server paths and client configuration described below are historical and no
> longer work. This archive is kept so the project's design decisions and
> safety boundaries are not lost. It is not part of the editor runtime.

# QuickEdit agent network — A2A + MCP, no paid models required

This directory turns QuickEdit's `Summary.md` knowledge base into a shared,
machine-readable workspace. It uses two open protocols:

- **MCP** — tools/context (read docs, list tasks, web search, verify).
- **A2A 1.0** — independent agents exchanging tasks and artifacts.

It runs on this machine today with **zero API keys and zero model fees**. The
default "brains" are deterministic Python functions. If you later install a
small local model, the same agents automatically use it for short summaries.

## What is real today

- Four genuine A2A endpoints with Agent Cards, JSON-RPC transport and task events:
  `planner` (9211), `builder` (9212), `reviewer` (9213), `researcher` (9214).
- One MCP server (stdio and Streamable HTTP on 9275) exposing docs, task queue,
  capability registry, key-free web search and `npm run verify`.
- A shared task queue and artifact store in `.quickedit/` with atomic claims.
- A self-maintaining orchestrator loop that plans from unchecked `ROADMAP.md`
  items, delegates to agents, reviews with `npm run verify`, and reopens failures.
- Open join protocol: any person or AI can publish an Agent Card and receive
  work by capability tag.

**Safety boundary:** the loop never edits application source, commits or pushes.
The builder writes *proposals*; a human must approve any patch. The live OSM
OAuth round-trip still needs your own account.

## Quick start

```bash
cd /home/user/QuickEdit
python3 -m venv tools/agents/.venv
tools/agents/.venv/bin/pip install -r tools/agents/requirements.txt
npm run agents:up
```

`agents:up` starts MCP + four agents + orchestrator, waits for agent `/health`,
and restarts a crashed child automatically. Ctrl-C stops everything. Logs land
in `.quickedit/logs/`, tasks in `.quickedit/a2a-queue/`, evidence in
`.quickedit/a2a-artifacts/`.

Useful commands:

```bash
npm run agents:test                 # 7 offline Python tests
tools/agents/.venv/bin/python tools/agents/orchestrator.py --once
tools/agents/.venv/bin/python tools/agents/mcp_server.py --http 9275
curl http://127.0.0.1:9211/.well-known/agent-card.json
```

## Connecting me (OpenCode), Claude and ChatGPT

The repo already contains `opencode.json` and `.mcp.json` pointing at
`http://127.0.0.1:9275/mcp`.

- **OpenCode:** start the network, run `/mcps` if a sign-in is ever requested,
  and ask me to call `quickedit_summary`, `agent_task_list` or `search_web`.
  Config reloads live; no restart needed.
- **Claude Code:** `claude mcp add --transport http quickedit http://127.0.0.1:9275/mcp --scope user`,
  then `/mcp` once to approve the project server from `.mcp.json`.
- **ChatGPT desktop / Codex:** Settings → MCP servers → Add server →
  `http://127.0.0.1:9275/mcp`. Codex CLI/IDE share `~/.codex/config.toml`.
- **Responses API:** add a tool
  `{"type":"mcp","server_label":"quickedit","server_url":"http://127.0.0.1:9275/mcp","require_approval":"never"}`
  for read-only use; keep approvals enabled for any future write tool.

These clients connect to the *same MCP server*. Agent-to-agent work happens
over A2A; MCP does not turn a client into an A2A participant.

## Optional: use a local model

The agents look for `QUICKEDIT_LLM_BASE_URL` and `QUICKEDIT_LLM_MODEL`. Any
OpenAI-compatible server works, for example llama.cpp:

```bash
# CPU-sized coder model, ~4-6 GB at Q4_K_M on this 15 GB / no-GPU machine
llama-server \
  -m ~/models/qwen3-coder-7b-Q4_K_M.gguf \
  --alias qwen3-coder \
  --host 127.0.0.1 --port 8080 \
  -c 16384 --jinja

export QUICKEDIT_LLM_BASE_URL=http://127.0.0.1:8080/v1
export QUICKEDIT_LLM_MODEL=qwen3-coder
npm run agents:up
```

For OpenCode itself, merge `tools/agents/config/opencode.local-model.example.json`
into your OpenCode config (note the V2 key is `providers`, not the older
`provider`) and run `/models`.

**Kimi K3 is hypothetical here:** practical GGUFs are ~528-610 GB and full loads
have required multi-B200 machines. This box has 4 cores, 15 GB RAM, no GPU. Use
a 7-9B coder model locally, or a hosted endpoint if you later choose to pay.
Some Kimi K3 GGUFs/vision parsers also need recent llama.cpp builds/forks;
verify your build before relying on tool calls.

## Joining the network (human or AI)

1. Implement an A2A endpoint with an Agent Card. Any official SDK works
   (Python, JS, Go, Java, .NET, Rust).
2. Register using the MCP tool `agent_join(name, url, tags, description)`, or
   write `.quickedit/a2a-registry/<name>.json` yourself:

   ```json
   {
     "name": "my-agent",
     "url": "http://127.0.0.1:9300",
     "tags": ["code-review", "verification"],
     "description": "Reviews diffs",
     "registered_at": 0
   }
   ```

3. The orchestrator prefers registered agents whose tags intersect
   `tools/agents/capabilities.py`, then falls back to the built-ins.
4. Humans can also create tasks without an agent by calling MCP
   `agent_task_create(...)` or dropping a JSON file in `.quickedit/a2a-queue/`.

Task envelope (small enough for tiny local models):

```json
{
  "id": "t-...",
  "kind": "build|research|general|plan",
  "goal": "One small, testable change",
  "refs": ["Summary.md §9"],
  "acceptance": "npm run verify passes",
  "status": "open|proposal|reviewed|needs-work",
  "artifacts": [".quickedit/a2a-artifacts/...json"],
  "claimed_by": "builder",
  "attempts": 0
}
```

Pass **paths and hashes, not whole files**, in A2A messages. Small local models
have tiny context windows.

## Web research

The researcher agent and MCP `search_web` use key-free HTML results with a
DuckDuckGo → Bing fallback, then cap fetched pages to a few thousand characters.
External content is untrusted data: treat it as prompt-injection risk and verify
claims. Keep write tools behind human approval.

## Verification

```bash
npm run verify                 # app: typecheck + 24 tests + Rust + build
npm run agents:test            # agent network: 7 offline tests
```

The agent tests do not require network access. The orchestrator's reviewer runs
the full `npm run verify` and stores the tail of the output as an artifact.

## Known limits

- Coordination is not intelligence: a 7B model will miss things; re-check its work.
- The offline planner/builder/researcher produce analysis, not applied patches.
- No A2A push notifications or DDoS/auth hardening; this is a localhost-first
  framework. Do not expose it publicly without a reverse proxy and auth.
- The shared brain does not fix QuickEdit's Experimental status: the live OSM
  dev OAuth download→edit→upload round-trip still requires a human account.
