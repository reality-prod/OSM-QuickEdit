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
6. **No server of our own.** The deployed site is static. OAuth PKCE and OSM
   API calls run in the browser; the current graph and server baseline are
   autosaved locally, while undo/redo history remains in session memory. Only
   an explicit upload sends a changeset to OpenStreetMap.
7. **Storage is not a backend.** The current graph/baseline autosave uses browser `localStorage`; undo/redo
   history is memory-only. `osm-auth` also stores its token and temporary PKCE
   state in `localStorage`. This is client-side persistence, not a remote store.

## Key modules

| Path | Responsibility |
| ---- | -------------- |
| `src/core/types.ts` | OSM primitive types, tags, bounds |
| `src/core/graph.ts` | In-memory OSM dataset, CRUD, way/node topology |
| `src/core/history.ts` | Undo/redo stack, change classification |
| `src/core/operations.ts` | High-level editing actions |
| `src/core/validation.ts` | Rule engine + built-in rules |
| `src/core/presets.ts` | Presets, fields and tag suggestions |
| `src/core/geometry.ts` | Distances, areas, bounds, vector algorithms and projections |
| `src/core/xml.ts` | OSM XML parse/serialise |
| `src/api/oauth.ts` | OAuth 2.0 PKCE state machine |
| `src/api/client.ts` | OSM API v0.6 requests |
| `src/imagery/sources.ts` | Imagery catalogue + attribution |
| `src/ui/map.ts` | Leaflet map and SVG OSM overlay |
| `src/ui/panels.ts` | Sidebar, tag editor, layers, validation, changes |
| `crates/quickedit-core/` | Rust geometry, vector processing, diff/validation/XML, exported to wasm |

## Release stages and definition of done

See [ROADMAP.md](ROADMAP.md). "Done" is not a single file — it means the Rust
core, API layer, auth, editing tools, validation and upload flow all work end to end.

## Runtime integrity and API contracts

The module diagram above describes ownership; the following runtime contracts keep the browser graph, the Rust/WASM core and the OpenStreetMap server in sync.

### One computation boundary

`src/wasm/bridge.ts` is the runtime boundary between TypeScript and the Rust/WASM package. It owns initialization, reports the active backend and exposes TypeScript fallbacks. The OSM API client uses the bridge for XML parsing and changeset serialization. `EditorState.validate()` uses the same bridge. After WASM initializes, the editor validates again so startup results from the TypeScript fallback are not mistaken for the final WASM result.

### Atomic local edits

`EditorState.perform()` now applies a mutation to a private graph clone. Only after the operation succeeds is the working graph installed and the previous graph recorded in history. An exception cannot leave a partially changed live graph without an undo entry. No-op operations do not create history entries.

### OSM XML and validation parity

The Rust and TypeScript XML parsers reject malformed roots, duplicate primitive IDs, missing identifiers or references, invalid numeric metadata, and node coordinates outside WGS84. Primitive child records are checked against their containing node, way or relation. Validation rules use stable issue IDs, severities, messages and ordering; the Rust entry point accepts the same optional download bounds as the TypeScript fallback.

### Upload lifecycle and failure semantics

An upload follows this order:

1. Compute a create/modify/delete diff. Creates and modifications are ordered node → way → relation; deletes are ordered relation → way → node.
2. Block validation errors that reference objects in the submitted diff. Unrelated pre-existing map errors do not block an independent edit.
3. Read and cache OSM capabilities, then reject an oversized changeset, an overlong way, duplicate changes, or invalid create/update IDs before opening a changeset.
4. Create the changeset, submit the XML diff once, validate the returned `diffResult`, and require every created or modified object to have a server ID and version before local references are remapped.
5. Reject conflicting ID remaps instead of overwriting graph objects. A changeset-close failure is reported separately from a successful upload.

Network retries are asymmetric. GET requests may retry transient network failures and 502/503/504 responses; explicit 429 responses may retry using `Retry-After`. A write request that loses its connection is never blindly resent because the server may already have accepted it. The error tells the mapper to check the changeset before manually retrying. An HTTP-success upload with an invalid or incomplete `diffResult` is treated as ambiguous, not safe to retry.

These safeguards do not replace a live OpenStreetMap development-server round-trip; that remains an Alpha release gate.
## Map authoring and imagery policy

Line and area vertices remain transient map-tool state while a feature is being drawn. The SVG preview follows the pointer, and an area preview shows its fill and closing edge. Finishing a valid draft creates its nodes and way in one `EditorState.perform()` transaction; cancelling or switching tools discards the draft without leaving orphan nodes or extra undo entries. Lines require at least two vertices and areas at least three.

The editor reads the OpenStreetMap API capabilities document and filters imagery sources that match its published imagery blacklist from the Layers picker. If capabilities cannot be fetched, the curated catalogue remains visible and the limitation is logged; the live API policy still needs to be checked before production upload workflows are signed off.

The map position is saved separately on map movement and also included in autosave snapshots. Startup prefers the dedicated, most recently updated map-position value, then falls back to the autosave snapshot and finally the default view.
