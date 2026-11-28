"""Optional local-model adapter for QuickEdit's A2A agents.

Set QUICKEDIT_LLM_BASE_URL (e.g. http://127.0.0.1:8080/v1) and
QUICKEDIT_LLM_MODEL to let agents use llama-server / Ollama / any OpenAI-compatible
endpoint. With no env vars the deterministic offline brains are used instead.
No key is required; never put paid credentials in this repo.
"""

from __future__ import annotations

import os

import httpx


def model_enabled() -> bool:
    return bool(os.environ.get("QUICKEDIT_LLM_BASE_URL") and os.environ.get("QUICKEDIT_LLM_MODEL"))


async def think(system: str, user: str, max_tokens: int = 700, timeout: float = 20.0) -> str | None:
    """Return a short completion, or None when no model is configured/available."""
    if not model_enabled():
        return None
    base = os.environ["QUICKEDIT_LLM_BASE_URL"].rstrip("/")
    model = os.environ["QUICKEDIT_LLM_MODEL"]
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(
                f"{base}/chat/completions",
                json={
                    "model": model,
                    "messages": [
                        {"role": "system", "content": system},
                        {"role": "user", "content": user[:8000]},
                    ],
                    "max_tokens": max_tokens,
                    "temperature": 0.2,
                },
            )
            resp.raise_for_status()
            data = resp.json()
        return data["choices"][0]["message"]["content"].strip()
    except Exception:
        return None
