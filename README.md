<p align="center">
  <img src="assets/logo.svg" alt="QuickEdit" width="96" height="96" />
</p>

<h1 align="center">QuickEdit</h1>

<p align="center"><strong>A friendly, powerful editor for OpenStreetMap.</strong></p>
<p align="center">TypeScript · Rust + WebAssembly · GPL-3.0-or-later</p>

> **Status: Alpha (`0.2.0-alpha.1`).** The editor, Rust/WASM core and direct OSM
> API upload path are implemented. Authentication and upload still need a
> repeatable live round-trip against the OSM development server before this can
> be called beta-ready. See [ROADMAP.md](ROADMAP.md) for release gates.

QuickEdit brings together the best ideas of three remarkable open-source editors:

- **iD** — approachable design, gentle editing workflow, clear presets and tags.
- **Rapid** — modern mapping tooling, QA-first mindset and rapid iteration.
- **JOSM** — depth: validation, filters, batch operations, relation editing and a serious data model.

...and packages them in a clean Violet interface with friendly buttons, an
accessible colour scheme and a logo that is ours.

## What works today

- Landing page and a full-screen editor (`/editor.html`) with a Leaflet map.
- Free global imagery sources (Esri World Imagery, Sentinel-2 cloudless, NASA GIBS, OSM, Carto, OpenTopoMap) with correct attribution.
- OSM data in a typed, undoable graph: nodes, ways, relations and tags.
- Tools: select/move nodes, draw lines and areas, delete, tag editor, presets, line simplification and geometry transforms.
- OSM sign-in using `osm-auth` (OAuth 2.0 Authorization Code + PKCE); the deployment supplies a public client ID.
- OSM data loads automatically for the map view (zoom 14+), merged into your working copy without counting as edits.
- Town, street, place and POI names on the map, including a names-only overlay on aerial imagery.
- Batch operations: search, select all matches, set/remove a tag or delete them together.
- OSM API v0.6 client: bbox download, changeset create, upload with `<create>/<modify>/<delete if-unused>`, close, conflict and rate-limit handling.
- Full editing workflow: select/move, add nodes/lines/areas, split/merge/simplify ways, delete with reference cleanup, undo/redo, presets, tag editor, relations, search and validation.
- Local autosave/restore of the working graph and server baseline, OSM XML import/export and a review-before-upload dialog. Undo/redo history is currently session-only.
- Validation rules ported in spirit from iD and JOSM.
- Rust core (geometry, vector processing, diffing, OSM XML, validation) compiled to WebAssembly and used by the UI, with a TypeScript fallback.
- `npm run verify` runs TypeScript tests, Rust tests, typecheck and the production build.
- `npm run clean` / `npm run clean:all` to remove build artifacts and dependencies.

## Quick start

```bash
git clone https://github.com/reality-prod/OSM-QuickEdit.git
cd OSM-QuickEdit
npm install
npm run dev             # http://localhost:5173  (landing page)
# http://127.0.0.1:5173/editor.html  (editor)
```

Rust / WebAssembly (optional for development, required for the wasm-accelerated build):

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
npm run build:wasm
npm run test:rust
```

Production / verification:

```bash
npm run verify          # typecheck + tests + Rust tests + production build
npm run clean           # remove build outputs
npm run clean:all       # also remove node_modules and Rust target dirs
```

## Sign-in and deployment

Users never enter a client ID. QuickEdit delegates the PKCE challenge and token exchange to `osm-auth`, and handles the single-page callback explicitly. The deployment supplies its public OSM OAuth client ID through `VITE_OSM_CLIENT_ID`; browser apps must not contain a client secret. Forks should register their own application. The library stores the access token in browser `localStorage`.

**Maintainer setup (once):**

1. On openstreetmap.org → *My settings* → *OAuth 2 applications* → *Register new application*.
   Leave *Confidential application* **unchecked**, tick `read_prefs` and `write_api`, and list every
   redirect URI you serve the editor from, one per line, for example:
   `https://reality-prod.github.io/OSM-QuickEdit/editor.html` and `http://127.0.0.1:5173/editor.html`.
2. In the GitHub repository: *Settings → Secrets and variables → Actions* → add the secret `OSM_CLIENT_ID`.
   Optionally add `OSM_DEV_CLIENT_ID` (a **separate** app registered on `master.apis.dev.openstreetmap.org`) and the
   variable `OAUTH_REDIRECT_URI` if the deployed URL is not simply where the page is served.
3. *Settings → Pages → Source: GitHub Actions*. Every push to `main` builds and deploys the site.

**Local development:** copy `.env.example` to `.env.local` and fill in a client ID registered with
`http://127.0.0.1:5173/editor.html`. Without one, the sign-in dialog explains that the deployment maintainer must configure the application client ID.

## Project layout

```
index.html          Landing page
editor.html         Editor shell
src/landing/        Landing page styles + interactions
src/editor/         Application bootstrap
src/core/           OSM model, history, geometry, validation, presets, search
src/api/            OSM API v0.6 client and `osm-auth` OAuth2 adapter
src/imagery/        Free imagery source catalogue
src/ui/             Components: toolbar, panels, modals, map renderer
src/styles/         Violet design system (tokens, components, layout)
crates/quickedit-core/  Rust library + wasm-bindgen exports
tests/              TypeScript unit tests
scripts/clean.mjs   Clean-all script
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for details and [CONTRIBUTING.md](CONTRIBUTING.md)
for how to help.

## Licence and attribution

QuickEdit is free software licensed under the [GNU General Public License v3.0 or later](LICENSE).
Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the
[Open Database License](https://opendatacommons.org/licenses/odbl/). Imagery attribution is displayed in
the editor and documented in [IMAGERY.md](IMAGERY.md).

QuickEdit is an independent project and is not affiliated with OpenStreetMap Foundation, Meta, or the iD/Rapid/JOSM teams.
