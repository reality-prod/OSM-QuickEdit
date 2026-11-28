# Architecture

QuickEdit is a browser application with a Rust computation core.

```
        ┌──────────────────────────────────────────────┐
        │  Landing page (index.html, src/landing)      │
        └──────────────────────┬───────────────────────┘
                               │ "Open editor"
        ┌──────────────────────▼───────────────────────┐
        │  Editor shell (editor.html, src/editor)      │
        │  UI components (src/ui) + design system      │
        └──────┬──────────────────────┬────────────────┘
               │                      │
       ┌───────▼────────┐    ┌────────▼────────┐
       │ TS core        │    │ API layer       │
       │ model/history  │    │ OAuth2 PKCE     │
       │ geometry       │    │ OSM API v0.6    │
       │ validation     │    │ XML encode/decode│
       │ presets/search │    └────────┬────────┘
       └───────┬────────┘             │ HTTPS
               │ wasm-bindgen         ▼
       ┌───────▼────────┐     ┌────────────────┐
       │ Rust core      │     │ openstreetmap.org │
       │ geometry/diff  │     └────────────────┘
       │ XML/validation │
       └────────────────┘
```

## Design principles (borrowed from iD, Rapid and JOSM)

1. **Typed graph, immutable history.** Entities are nodes, ways and relations
   with tags and version metadata. Every edit is a snapshot in `History`, giving
   reliable undo/redo like JOSM and iD.
2. **Actions, not ad-hoc mutation.** Operations (`addNode`, `moveNode`,
   `addWay`, `deleteElement`, `setTag`) are functions that produce a new graph
   and can be composed, tested and replayed — Rapid/iD style.
3. **Validation as a first-class citizen.** iD's friendly warnings and JOSM's
   thorough validator share one rule engine with severity levels.
4. **Presets and fields.** Human-friendly tagging flows from iD, extended with
   Rapid's QA fields.
5. **Explicit network boundary.** All OSM API interaction goes through one
   client with typed requests, retries and clear error types. No direct fetch
   calls in UI code.
6. **No server of our own.** OAuth PKCE + direct API calls keep the project
   cheap to host and privacy friendly.

## Key modules

| Path | Responsibility |
| ---- | -------------- |
| `src/core/types.ts` | OSM primitive types, tags, bounds |
| `src/core/graph.ts` | In-memory OSM dataset, CRUD, way/node topology |
| `src/core/history.ts` | Undo/redo stack, change classification |
| `src/core/operations.ts` | High-level editing actions |
| `src/core/validation.ts` | Rule engine + built-in rules |
| `src/core/presets.ts` | Presets, fields and tag suggestions |
| `src/core/geometry.ts` | Distances, areas, bounds, projections |
| `src/core/xml.ts` | OSM XML parse/serialise |
| `src/api/oauth.ts` | OAuth 2.0 PKCE state machine |
| `src/api/client.ts` | OSM API v0.6 requests |
| `src/imagery/sources.ts` | Imagery catalogue + attribution |
| `src/ui/map.ts` | Leaflet map and SVG OSM overlay |
| `src/ui/panels.ts` | Sidebar, tag editor, layers, validation, changes |
| `crates/quickedit-core/` | Rust equivalents of geometry/diff/validation/XML, exported to wasm |

## Release stages and definition of done

See [ROADMAP.md](ROADMAP.md). "Done" is not a single file — it means the Rust
core, API layer, auth, editing tools, validation and upload flow all work end to end.
