# Changelog

All notable changes are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
semantic-ish pre-release versions (`0.2.0-alpha.1`).

## [0.2.0-alpha.1] - 2026-11-28

### Added

- One-click OSM sign-in: the OAuth client ID is injected at build time from `OSM_CLIENT_ID`
  (GitHub secret); the dialog no longer asks for one. Custom IDs remain under *Advanced options*.
- Automatic OSM data loading for the visible map (zoom 16+), with area memory, splitting of
  over-large boxes and a status pill. Manual *Download map* still works.
- Name labels on the map (places, streets along the road, areas, POIs) with collision avoidance, and a
  names-only reference overlay for aerial imagery.
- Batch operations on search results: select all matches, bulk tag edit, bulk delete.
- GitHub Pages deployment workflow and `.env.example`.
- Refreshed landing page.

### Fixed

- `quickedit-core` failed to compile with `quick-xml` 0.42 (names are `&str`; `unescape_value`
  replaced by `normalized_value`). Also cleared two clippy lints that failed CI with `-D warnings`.
- Downloaded OSM data was merged into the working copy but not the server baseline, so it showed up
  as local "creates" and could be turned into deletes by undo. It is now adopted into the baseline and
  every undo snapshot (`EditorState.mergeServerData`).
- MapTiler key could only be saved while an object was selected.

### Changed

- Version `0.2.0-alpha.1`; repository links point to `reality-prod/OSM-QuickEdit`.

## [Unreleased]

### Added

- Added Rust/WebAssembly vector primitives for point-in-polygon and metre-tolerance Ramer–Douglas–Peucker simplification, with matching TypeScript fallbacks and unit-test fixtures.
- Added a context-menu action to simplify selected open ways while preserving endpoints, shared nodes and directly referenced relation nodes.
- Vendored all 352 SVG assets from iD's Font Awesome and iD sprite directories, with a matching root-filter-inverted dark-mode copy for each asset. Preset and editing-operation icons resolve from the copied source files, and the schema refresh script updates both icon sets.
- Added JOSM-style “select similar” workflows, batch preset application and shared-tag editing for multi-selection, plus one-step bulk tag changes and common-tag removal.
- Added a four-corner area squaring operation (Q), an explicit open-line/area conversion control, and geometry-aware preset application that closes a valid open way when an area preset is chosen.
- Feature headers and change lists use translated iD preset labels, including labels such as “Detached House”, instead of leaking raw tag values and generic OSM element types.
- Vendored the iD Tagging Schema snapshot, including 1,608 translated searchable presets, 766 fields, categories, defaults, deprecated/discarded tags and English labels.
- Added a repeatable `npm run schema:update` command to refresh the vendored schema data and all light/dark SVG assets.
- Added a documented-shape `.env.example` template for local OAuth configuration.

### Changed

- Rebuilt the landing page around the actual editing workflow, local-first data model and honest Alpha/beta status instead of generic marketing claims.
- OAuth callback handling now exchanges the returned authorization code directly through the saved PKCE verifier, then removes one-time code/state parameters from the address bar.
- Privacy and architecture documentation now accurately state that autosaves and osm-auth tokens are stored in browser localStorage, not on a QuickEdit server or in sessionStorage.
- The feature picker searches point, line, area and relation presets even when nothing is selected. Multi-selection filters presets to those compatible with the whole selection.
- Sidebar selection editing distinguishes single-feature details from multi-feature batch editing. Theme changes re-render the icon set so the correct light or inverted dark SVG is displayed.
- Presets are schema-driven rather than a hand-maintained TypeScript array. The adapter resolves translated labels, field templates, primary/optional fields, categories, geometry and search terms; exact tag matching uses a prebuilt index.
- Removed the optional local A2A/MCP runtime, its launch configuration and npm scripts. Contributor documentation, the Rust/WASM core and editor functionality remain intact.

### Fixed

- The OSM development endpoint no longer reuses the production OAuth client ID; development sign-in requires its own separately registered application.
- GitHub Pages builds fall back to the checked-in local OAuth configuration when Actions secrets are unset, instead of allowing empty workflow environment variables to shadow Vite's `.env` values.
- Automatic OSM loading begins at zoom 14 and can recursively subdivide oversized viewport requests into smaller chunks (up to four split levels), rather than refusing to load until zoom 16.
- Editor theme aliases resolve through the shared design tokens instead of maintaining a second independent set of light/dark colors in `editor.css`.

- Initial experimental scaffold: landing page, editor shell, Violet design system and logo.
- Typed OSM model, history and editing operations with unit tests.
- Rust core crate with geometry, validation, diff and OSM XML modules.
- OSM OAuth 2.0 PKCE and API v0.6 client.
- Free global imagery catalogue and attribution handling.
- `clean`, `clean:dist` and `clean:all` npm scripts.
- GPL-3.0 licence, contributing/security/privacy docs and GitHub workflows.

### Changed

- Wired the full editor runtime: Leaflet map with SVG OSM overlay, toolbar,
  keyboard shortcuts, sidebar panels, search, modals, auth and upload flow.
- Rust core is now loaded at runtime from `dist/wasm` with a TypeScript fallback;
  fixed `wasm-opt` compatibility and i64 changeset-ID marshalling.
- OSM changesets now use the API-correct `<modify>` section and `if-unused` deletes.
- Added OSM XML import/export, relation members, conflict feedback and local autosave.
- Upgraded Vitest to remove development dependency advisories.

[Unreleased]: https://github.com/reality-prod/OSM-QuickEdit/compare/v0.2.0-alpha.1...HEAD
