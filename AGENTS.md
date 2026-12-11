# Contributor Guide — QuickEdit project conventions

This file is the canonical contributor guide for the QuickEdit repository.
Read `Summary.md` first for a snapshot of the current state, then use this file
for project invariants and conventions.

## 1. What this project is

QuickEdit is a browser-based OpenStreetMap editor that merges the best ideas of
**iD** (friendly presets and first-run UX), **Rapid** (QA-first workflow and fast
iteration) and **JOSM** (validation, filters, relation editing, enterprise depth).
It has a violet visual identity, an original SVG logo, a landing page, and a
full-screen editor.

- License: **GPL-3.0-or-later** (`LICENSE`).
- Stack: TypeScript + Vite + Leaflet on the frontend; Rust + `wasm-bindgen` core
  compiled to `wasm32-unknown-unknown`; Vitest + `cargo test` for tests.
- No backend of our own. OAuth 2.0 PKCE and direct OSM API v0.6 calls from the
  browser. No client secret is shipped or stored.
- Release stages: **Experimental → Alpha → Beta → Final**. Do not declare a
  stage complete unless every checkbox for it in `ROADMAP.md` is satisfied.

Original user brief: `/home/user/a.tst`.
Reference repos already present locally: `/home/user/josm`, `/home/user/iD`,
`/home/user/rapid`. Do not re-clone them; read them when you need precedent.

## 2. Environment and commands

- Node >= 20, npm >= 10, Rust toolchain with the `wasm32-unknown-unknown` target,
  and `wasm-pack` (v0.15.1 was used successfully).
- Install: `npm install`
- Refresh the vendored iD schema and SVGs: `npm run schema:update`
- Dev server: `npm run dev` (landing at `/`, editor at `/editor.html`)
- **Always verify before reporting success:**

  | Command | What it checks |
  | ------- | -------------- |
  | `npm run typecheck` | `tsc --noEmit` |
  | `npm test` | Vitest suite (7 files / 24 tests at last check) |
  | `npm run test:rust` | Cargo suite (14 tests at last check) |
  | `npm run build` | Typecheck + Vite production build into `dist/` |
  | `npm run verify` | All four of the above in sequence |
  | `npm run build:wasm` | Rebuild `public/wasm/` from the Rust crate |
  | `npm run check:wasm` | `cargo check --target wasm32-unknown-unknown` |
  | `npm audit` | Dependency advisories (0 at last check) |

- Cleaning: `npm run clean` (build outputs/caches), `npm run clean:dist`
  (outputs only), `npm run clean:all` (also `node_modules` and Rust `target/`).
  `clean` removes `public/wasm/`, so rerun `build:wasm` before a full `build`
  if you need the Rust backend present.

## 3. Repository map

```
index.html, src/landing/        Landing page
editor.html, src/editor/main.ts Editor bootstrap / runtime wiring
src/styles/tokens.css           Violet design tokens, rounded font scale
src/styles/landing.css, editor.css
src/core/types.ts               OSM primitives (Node/Way/Relation), ElementRef
src/core/graph.ts               In-memory graph, topology, IDs, bounds
src/core/history.ts             Snapshot undo/redo, diff classification
src/core/operations.ts          add/move/split/merge/delete/tag actions
src/core/geometry.ts            haversine, length, area, bounds
src/core/validation.ts          Severity-tagged rule engine
src/core/presets.ts             Typed adapter over the vendored iD Tagging Schema
src/data/id-tagging-schema/     Vendored presets, fields, translations and tag metadata
src/assets/icons/id/            Source SVG assets copied directly from iD
scripts/update-id-schema.mjs    Refresh the vendored schema and source SVGs
src/core/search.ts              Overpass-like query parser
src/core/shortcuts.ts           Keyboard shortcut catalogue
src/core/state.ts               EditorState: graph + history + selection + autsave
src/core/xml.ts                 OSM XML parse/serialise, diffResult reconciliation
src/api/oauth.ts                OAuth 2.0 PKCE state machine and token storage
src/api/client.ts               OSM API v0.6 client; all network I/O lives here
src/imagery/sources.ts          Curated free imagery + attribution metadata
src/wasm/bridge.ts              Dynamic WASM import + TypeScript fallback
src/ui/map.ts                   Leaflet map, SVG OSM overlay, drawing tools
src/ui/panels.ts                Sidebar: presets/tags/validation/changes/layers
src/ui/modals.ts                Auth, help, upload, conflict, confirm dialogs
crates/quickedit-core/          Rust geometry/diff/validation/XML + wasm exports
tests/                          Vitest tests
.github/                        CI, release, CodeQL, Dependabot, templates
```

## 4. Critical invariants (do not regress these)

1. **OSM API XML correctness.** `osmChange` sections are `<create>`, `<modify>`,
   `<delete>` — **never** `<update>`. Deletes carry `if-unused="true"`.
   Order is deterministic: creates/updates node→way→relation, deletes reversed.
2. **diffResult.** Consume `new_id` and `new_version`; remap negative temporary
   IDs in every referencing way/relation member. Never blindly keep local IDs.
3. **OAuth.** Browser-only PKCE/S256, no secret. Production authorize
   `https://www.openstreetmap.org/oauth2/authorize`, token `/oauth2/token`,
   scope `read write_api`. Dev endpoint `master.apis.dev.openstreetmap.org`.
   Token storage respects the "remember me" choice (local vs session storage).
4. **WASM marshalling.** `osmChangeXml` takes an `i64` changeset ID, so the TS
   bridge must pass `BigInt(changesetId)`. The generated package is loaded from
   `dist/wasm`, resolved against `document.baseURI` (not the bundle URL).
   `wasm-opt` is disabled in `Cargo.toml` metadata; keep it that way unless you
   re-enable bulk-memory validation deliberately.
5. **Imagery.** Only free, traceable sources; **no Bing**. MapTiler requires a
   user-supplied key in `localStorage['quickedit.maptilerKey']`. Record used
   imagery into the changeset `imagery_used` tag.
6. **State transitions.** All graph mutations go through `EditorState.perform()`
   or an operation in `src/core/operations.ts` so history stays coherent. UI
   code must not mutate `Graph` objects outside a recorded action.
7. **No secrets or credentials in the repo.** Redirect URI and client ID are
   entered by the user in the Sign-in dialog.

## 5. Conventions

- TypeScript is strict; prefer explicit types over `any`. New network calls go
  into `src/api/client.ts`, never directly in UI modules.
- Rust modules stay `cargo fmt`-clean and unit-tested. Keep TS and Rust behaviour
  in sync for diff, XML and validation; the TS fallback must remain functional.
- CSS uses tokens from `src/styles/tokens.css`. Keep buttons rounded and
  friendly; violet is the primary hue. Avoid green/pink as the main scheme.
- Escape all user/API strings before injecting into `innerHTML` templates
  (`escapeHtml` helpers exist in `panels.ts` and `modals.ts`).
- Tests live in `tests/*.test.ts` (jsdom environment for DOM-dependent code).
  Add a test whenever you fix a bug.
- Commit incrementally with descriptive messages; do not push or create remote
  repositories without the user's explicit request.

## 6. Working style

- Investigate unfamiliar files as potential user work; do not overwrite blindly.
- Prefer targeted `edit` changes over rewriting whole files.
- Run `npm run verify` after any code change; add `npm run build:wasm` when Rust
  changed, then rebuild so `dist/wasm` matches.
- Be honest about status. A live round-trip against the OSM dev API with real
  OAuth credentials has **not** been performed; do not claim Alpha is signed off
  until that and the remaining `ROADMAP.md` items are done.
- See `Summary.md` for the exact outstanding work and the next recommended moves.
