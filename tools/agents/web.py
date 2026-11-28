"""Key-free web research helpers used by the researcher A2A agent and MCP tool.

Uses DuckDuckGo's HTML endpoint and direct URL fetches. No API key, no paid tier.
All responses are capped so small local models do not drown in context.
"""

from __future__ import annotations

import base64
import html
import re
from html.parser import HTMLParser
from urllib.parse import quote, urljoin, urlparse

import httpx

UA = "QuickEdit-Research/0.1 (local, open source; contact: repo owner)"


class _ResultParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.results: list[dict[str, str]] = []
        self._current: dict[str, str] | None = None
        self._capture: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attrs_d = dict(attrs)
        classes = attrs_d.get("class", "")
        if tag == "div" and "result" in classes and "result--more" not in classes:
            self._current = {"title": "", "url": "", "snippet": ""}
        if not self._current:
            return
        if tag == "a" and "result__a" in classes and attrs_d.get("href"):
            self._current["url"] = html.unescape(attrs_d["href"])
            self._capture = "title"
        elif tag in {"a", "div"} and ("result__snippet" in classes or "result__extras" in classes):
            self._capture = "snippet"

    def handle_data(self, data: str) -> None:
        if self._current and self._capture:
            self._current[self._capture] += data

    def handle_endtag(self, tag: str) -> None:
        if tag in {"a", "div"}:
            self._capture = None
        if tag == "div" and self._current and (self._current["title"] or self._current["url"]):
            self.results.append(self._current)
            self._current = None


def _strip(value: str, length: int) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", value))).strip()[:length]


def _duckduckgo(query: str, limit: int, timeout: float) -> list[dict[str, str]]:
    url = f"https://html.duckduckgo.com/html/?q={quote(query)}"
    resp = httpx.get(url, headers={"User-Agent": UA}, timeout=timeout, follow_redirects=True)
    resp.raise_for_status()
    parser = _ResultParser()
    parser.feed(resp.text[:400_000])
    out: list[dict[str, str]] = []
    for item in parser.results:
        target = item["url"]
        if "uddg=" in target:
            match = re.search(r"uddg=([^&]+)", target)
            if match:
                target = match.group(1)
        target = html.unescape(target)
        if not urlparse(target).scheme:
            target = urljoin(url, target)
        clean = {
            "title": _strip(item["title"], 300),
            "url": target[:1000],
            "snippet": _strip(item["snippet"], 600),
        }
        if clean["url"].startswith(("http://", "https://")):
            out.append(clean)
        if len(out) >= limit:
            break
    return out


def _bing(query: str, limit: int, timeout: float) -> list[dict[str, str]]:
    url = f"https://www.bing.com/search?q={quote(query)}"
    resp = httpx.get(url, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)"}, timeout=timeout, follow_redirects=True)
    resp.raise_for_status()
    out: list[dict[str, str]] = []
    for block in re.findall(r'<li class="b_algo".*?</li>', resp.text, flags=re.S)[: limit + 3]:
        title_match = re.search(r"<h2[^>]*>\s*<a[^>]+href=\"([^\"]+)\"[^>]*>(.*?)</a>", block, flags=re.S)
        if not title_match:
            continue
        href = html.unescape(title_match.group(1))
        encoded = re.search(r"[?&]u=a1([^&]+)", href)
        if encoded:
            try:
                raw = base64.urlsafe_b64decode(encoded.group(1) + "==")
                href = raw.decode("utf-8", errors="ignore")
            except Exception:
                pass
        snippet_match = re.search(r"<p[^>]*>(.*?)</p>", block, flags=re.S)
        out.append(
            {
                "title": _strip(title_match.group(2), 300),
                "url": href[:1000],
                "snippet": _strip(snippet_match.group(1), 600) if snippet_match else "",
            }
        )
        if len(out) >= limit:
            break
    return out


def web_search(query: str, limit: int = 5, timeout: float = 12.0) -> list[dict[str, str]]:
    """Return [{title, url, snippet}] from a key-free search, with fallback."""
    query = query.strip()
    if not query:
        return []
    for provider in (_duckduckgo, _bing):
        try:
            hits = provider(query, limit, timeout)
            if hits:
                return hits
        except Exception:
            continue
    return []


def fetch_url(url: str, limit: int = 12_000, timeout: float = 12.0) -> str:
    """Fetch a URL and return readable text, capped for small contexts."""
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        return f"refused URL scheme: {parsed.scheme}"
    try:
        resp = httpx.get(url, headers={"User-Agent": UA}, timeout=timeout, follow_redirects=True)
        resp.raise_for_status()
    except Exception as exc:
        return f"fetch failed: {exc}"
    text = re.sub(r"<script.*?</script>|<style.*?</style>", " ", resp.text, flags=re.I | re.S)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()[:limit]
