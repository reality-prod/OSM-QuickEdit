# Contributor Context — QuickEdit

QuickEdit lives at `/home/user/QuickEdit`. This file gives contributors a concise
project overview. The full contributor conventions are in `AGENTS.md`; the
point-in-time state is in `Summary.md`.

## Project in one paragraph

An open-source (GPL-3.0-or-later) OpenStreetMap editor combining iD's friendly
UX, Rapid's QA mindset and JOSM's depth. Violet design, original SVG logo,
landing page + full editor. TypeScript/Vite/Leaflet UI, Rust/WASM computation
core with a TypeScript fallback, browser-only OSM OAuth 2.0 PKCE and an OSM API
v0.6 client with full changeset upload. Status: **Alpha (`0.2.0-alpha.1`)**.

## Before you start

1. Read `Summary.md` for the latest verified state and outstanding items.
2. Read `AGENTS.md` for invariants and conventions.
3. Check `git status --short` and `git log --oneline -3`. Last known state:
   clean working tree at root commit `aca05e8`.
4. Original brief: `/home/user/a.tst`. Local reference repos: `/home/user/josm`,
   `/home/user/iD`, `/home/user/rapid` — study, do not re-clone.

## Common commands

```bash
cd /home/user/QuickEdit
npm install                 # only if node_modules is missing
npm run dev                 # landing /, editor /editor.html
npm run verify              # typecheck + Vitest + cargo test + Vite build
npm run schema:update       # refresh the vendored iD schema and source SVGs
npm run build:wasm          # after editing Rust; then npm run build
npm run clean               # build outputs/caches (removes public/wasm)
npm run clean:all           # also node_modules and Rust target/
npm audit                   # should report 0 vulnerabilities
```

Baseline at last verification: 24 TypeScript tests, 14 Rust tests, clean
typecheck, clean production build, 0 dependency advisories.

## Guardrails

- Never claim the editor is "done" or Alpha-complete without satisfying every
  checkbox in `ROADMAP.md`. A live OSM dev-API round-trip with real credentials
  is still outstanding.
- All graph edits must flow through `EditorState.perform()` / `src/core/operations.ts`
  so undo/redo remains coherent.
- Keep OSM API XML API-correct: `<modify>` (not `<update>`), `if-unused="true"`
  on deletes, diffResult `new_version` handling.
- OAuth uses PKCE with no client secret; scope `read write_api`; dev endpoint is
  `master.apis.dev.openstreetmap.org`. Never commit credentials.
- WASM `osmChangeXml` needs `BigInt(changesetId)`; generated files load from
  `dist/wasm` via `document.baseURI`; `wasm-opt` stays disabled in Cargo metadata.
- Escape untrusted strings before `innerHTML`; keep imagery free/traceable (no
  Bing) and propagate `imagery_used` into changeset tags.
- Add or update tests for every fix; keep Rust `cargo fmt`-clean.
- Do not push, open PRs or create remotes unless explicitly asked.

## Where to make changes

| Task | File(s) |
| ---- | ------- |
| Editing behaviour / undo | `src/core/state.ts`, `src/core/operations.ts`, `src/core/history.ts` |
| Map interaction / tools | `src/ui/map.ts` |
| Sidebar, tags, presets, layers | `src/ui/panels.ts` |
| Dialogs (auth/help/upload/conflict) | `src/ui/modals.ts` |
| Bootstrap / keyboard / status | `src/editor/main.ts` |
| API / OAuth | `src/api/client.ts`, `src/api/oauth.ts` |
| XML and diffResult | `src/core/xml.ts` (TS) + `crates/quickedit-core/src/xml.rs` (Rust) |
| Rust core / WASM exports | `crates/quickedit-core/src/*.rs`, `src/wasm/bridge.ts` |
| Imagery catalogue | `src/imagery/sources.ts`, `IMAGERY.md` |
| Tests | `tests/*.test.ts`, Rust `#[cfg(test)]` modules |

## Communication preference

The user wants a genuinely functional editor, not a UI mock. Report precisely
what was verified (commands and results) and what remains; avoid optimistic
claims about untested live-server behaviour.
