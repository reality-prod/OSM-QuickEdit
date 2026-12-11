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

### Fixed

- GitHub Pages builds now fall back to the checked-in local OAuth configuration when Actions secrets are unset, instead of allowing empty workflow environment variables to shadow Vite's `.env` values.
- Automatic OSM loading now begins at zoom 14 and can recursively subdivide oversized viewport requests into smaller chunks (up to four split levels), rather than refusing to load until zoom 16.
- Editor theme aliases now resolve through the shared design tokens instead of maintaining a second independent set of light/dark colors in `editor.css`.

### Added

- Vendored the iD Tagging Schema snapshot, including 1,608 translated searchable presets, 766 fields, categories, defaults, deprecated/discarded tags and English labels.
- Standalone source SVGs copied directly from iD, with preset icon resolution and attribution for the iD/Font Awesome licenses.
- A repeatable `npm run schema:update` command to refresh the vendored schema data and copied SVGs.
- A documented-shape `.env.example` template for local OAuth configuration.

### Changed

- Presets are schema-driven instead of a hand-maintained TypeScript array. The adapter resolves translated labels, field templates, primary/optional fields, categories, geometry and search terms; exact tag matching uses a prebuilt index.
- Removed the optional local A2A/MCP runtime, its launch configuration and npm scripts. Contributor documentation, the Rust/WASM core and editor functionality remain intact.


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
