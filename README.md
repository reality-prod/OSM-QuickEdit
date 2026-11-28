<p align="center">
  <img src="assets/logo.svg" alt="QuickEdit" width="96" height="96" />
</p>

<h1 align="center">QuickEdit</h1>

<p align="center"><strong>A friendly, powerful editor for OpenStreetMap.</strong></p>
<p align="center">TypeScript · Rust + WebAssembly · GPL-3.0-or-later</p>

> **Status: Experimental, entering Alpha.** The editor, Rust/WASM core and OSM
> API upload path are implemented and tested locally. A live upload against the
> OSM development API still needs real OAuth credentials, and advanced JOSM-style
> filters are not finished yet. See [ROADMAP.md](ROADMAP.md) for the exact
> definition of each release stage.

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
- Tools: select/move nodes, draw lines and areas, delete, tag editor, presets.
- OSM OAuth 2.0 PKCE sign-in against production or development endpoints.
- OSM API v0.6 client: bbox download, changeset create, upload with `<create>/<modify>/<delete if-unused>`, close, conflict and rate-limit handling.
- Full editing workflow: select/move, add nodes/lines/areas, split/merge ways, delete with reference cleanup, undo/redo, presets, tag editor, relations, search and validation.
- Local autosave/restore, OSM XML import/export and a review-before-upload dialog.
- Validation rules ported in spirit from iD and JOSM.
- Rust core (geometry, diffing, OSM XML, validation) compiled to WebAssembly and used by the UI, with a TypeScript fallback.
- `npm run verify` runs TypeScript tests, Rust tests, typecheck and the production build.
- `npm run clean` / `npm run clean:all` to remove build artifacts and dependencies.

## Quick start

```bash
git clone https://github.com/quickedit/quickedit.git
cd quickedit
npm install
npm run dev             # http://localhost:5173  (landing page)
# http://localhost:5173/editor.html  (editor)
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

## Register an OAuth 2.0 application

1. Sign in to OpenStreetMap → *My settings* → *OAuth 2 applications* → *Register your application*.
2. Name it `QuickEdit (local development)`.
3. Redirect URI: `http://localhost:5173/editor.html`.
4. Scope: `read write_api` (QuickEdit requests this automatically).
5. Put the client ID in `localStorage` as `quickedit.oauth.clientId` (or use the Sign in dialog in the editor, which stores it for you).

For the OSM development server (`https://master.apis.dev.openstreetmap.org`), choose **Development** in the sign-in dialog. Register a separate OAuth application there with the same redirect URI.

## Project layout

```
index.html          Landing page
editor.html         Editor shell
src/landing/        Landing page styles + interactions
src/editor/         Application bootstrap
src/core/           OSM model, history, geometry, validation, presets, search
src/api/            OSM API v0.6 client and OAuth2 PKCE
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
