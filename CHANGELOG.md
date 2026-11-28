# Changelog

All notable changes are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
semantic-ish pre-release versions (`0.1.0-experimental`).

## [Unreleased]

### Added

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

[Unreleased]: https://github.com/quickedit/quickedit/compare/v0.1.0-experimental...HEAD
