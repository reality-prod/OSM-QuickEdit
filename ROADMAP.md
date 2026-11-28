# Roadmap

QuickEdit progresses through four stages. **Experimental → Alpha → Beta → Final.**
Each stage has an objective definition of done so we never call one file "done".

## 0. Experimental *(complete)*

Goal: prove the merged architecture works and a person can make a reviewable edit.

- [x] Project scaffold, GPL licence, governance and CI files
- [x] Violet design system, logo and landing page
- [x] Typed OSM graph with undo/redo
- [x] Rust core with wasm32 target and wasm-bindgen exports
- [x] Free global imagery catalogue with attribution
- [x] Select/move/draw/delete tools, split/merge, tag editor and presets
- [x] OAuth2 PKCE sign-in flow
- [x] Complete OSM API client: changeset create, element upload, close, conflict handling
- [x] Search and validation panel wired into the map and sidebar
- [x] Basic relation editing (add/remove members and roles)
- [ ] Live "download → edit → upload" smoke test against OSM dev API with real credentials (needs a registered dev OAuth app and account)
- [x] JOSM-style filters and batch operations: boolean search, select all matches, bulk tag edit, bulk delete

## 1. Alpha *(current — `0.2.0-alpha.1`)*

**Done means all of the following:**

- [x] Rust processing finished: geometry, diff, XML and validation implemented and tested in Rust, exposed to the UI through wasm with a TypeScript fallback.
- [x] API processing finished: download by bbox/element, changeset lifecycle, diff upload, conflict detection/retry and rate-limit handling covered by tests.
- [ ] It can log in, edit, submit, pull and push changes: verified locally in a headless browser; a live round-trip against the OSM dev API with a real account is still required.
- [x] It can use OAuth2 and sign into OpenStreetMap with both production and development endpoints, including token refresh and clean sign-out.
- [x] It functions like a real editor: add tags, nodes, ways, relations, delete/undo/redo, validate, presets, layers and save locally.
- [x] Core features of iD, Rapid and JOSM are present: friendly presets (iD), QA/validation workflow (Rapid), search filters with batch operations, shortcuts and relation editing (JOSM).
- [x] Map data loads automatically for the visible area and place/street/feature names are drawn on the map.
- [x] Sign-in needs no user setup (client ID built in at deploy time).

## 2. Beta

- [ ] GeoJSON import/export (OSM XML import/export and local autosave/restore are already in place).
- [ ] Plugin API (inspired by JOSM) and preset/imagery extensibility.
- [ ] Accessibility audit (WCAG 2.2 AA), translations, docs and tutorials.
- [ ] Real-world field testing, telemetry-free crash reporting via user opt-in logs.
- [ ] Performance work for cities with >100k objects.

## 3. Final / 1.0

- [ ] Stable API and data format, semantic versioning.
- [ ] Security review of OAuth flow and XML handling.
- [ ] Full documentation, release pipeline and reproducible builds.
- [ ] Community governance and maintainer team in place.

> This is hours-to-days (and community-weeks) of work, not a five-minute task.
> Progress is committed incrementally and each stage is announced with a tag.
