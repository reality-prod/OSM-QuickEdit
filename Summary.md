# Summary.md — QuickEdit master knowledge base

> **This is the single source of truth for project context.** Contributors can
> read this first (`AGENTS.md` and `CLAUDE.md` point here); use it as a status
> report, architecture guide, bug ledger and to-do list. It deliberately
> contains the *why* as well as the *what* so work can continue without losing
> reasoning. Keep it updated when a decision is made or a stage is completed.

**Snapshot:** 2026-11-28 · `/home/user/QuickEdit` · `main` @ `aca05e8` (root
commit; the three knowledge-base files `AGENTS.md`, `CLAUDE.md` and this file
are new and uncommitted, awaiting user approval) · **Stage: Alpha (`0.2.0-alpha.1`) — live OSM
dev-API round-trip still unverified.**

---

## 0. TL;DR for contributors

- Working editor: landing page + Leaflet/SVG editor, full local edit loop,
  OAuth2 PKCE sign-in, OSM API v0.6 changeset upload, Rust/WASM core with TS
  fallback, GPL-3.0 project with docs/CI.
- `npm run verify` passes: typecheck + 24 Vitest tests + 14 Rust tests +
  production build. `npm audit` reports 0 vulnerabilities.
- Headless Chromium confirmed WASM loading, node/line creation, preset tagging,
  undo and the auth dialog.
- **Blockers for Alpha:** live download→edit→upload round-trip with real OSM dev
  credentials; advanced JOSM-style filters/batch operations; full conflict
  resolution UX. Also two integration gaps noted in §9 (Rust XML helpers exist
  but the API path still uses the TS implementations; `validateWithCore` is not
  wired into `EditorState`).
- Never claim "done" without checking every box in `ROADMAP.md`.

---

## 1. Original brief and definition of done

Source: `/home/user/a.tst` (verbatim intent):

1. Make a new folder called **QuickEdit**.
2. Study **JOSM** (`../josm`), clone/look at **Rapid**
   (`https://github.com/meta/rapid`) and look at **iD**
   (`https://github.com/openstreetmap/id`).
3. Build a new editor in TypeScript, Rust and other technologies: clean UI like
   iD/Rapid, enterprise features of JOSM, clean friendly buttons, nice colour
   scheme. User likes Rapid/iD logos but wants something new — **not green or
   pink**, "maybe something like **Violet**", friendly font, nice looking logo.
4. Merge all together: landing page, npm/bun for web, Rust `wasm32` target,
   original SVG logo, open source, GPL licence, `LICENSE`, `CONTRIBUTING.md`,
   `SECURITY.md` and other MD files, `.github` with workflows, README.
5. Add an npm **clean all** script that cleans every dist/build artifact.
6. Continue building UI/editor. "Done" = Rust processing finished, API
   processing finished, can log in / edit / submit / pull / push, OAuth2 OSM
   sign-in, add tags/nodes/etc., other iD/Rapid/JOSM functionality.
7. Release progression **Experimental → Alpha → Beta → Final**. Explicitly
   hours-to-days of work, not five minutes.

The user's consistent preference: a **genuinely functional editor**, not a token
UI mock. Report precisely what was verified; do not overstate.

---

## 2. Source-of-truth index

| Need | Read |
| ---- | ---- |
| Current stage / objective checkboxes | `ROADMAP.md` |
| User-facing feature list & setup | `README.md` |
| Architecture diagram & design principles | `ARCHITECTURE.md` |
| Changelog of decisions | `CHANGELOG.md` |
| Agent rules / commands / invariants | `AGENTS.md` |
| Claude tooling context | `CLAUDE.md` |
| Imagery terms & attribution | `IMAGERY.md` |
| This knowledge base | this file |
| Original request | `/home/user/a.tst` |
| Reference implementations | `/home/user/josm`, `/home/user/iD`, `/home/user/rapid` |

---

## 3. Reference editor research — what was borrowed and why

The three reference repositories were inspected locally (already present; not
re-cloned). QuickEdit does **not** copy their code wholesale — GPL/iD MIT/ Rapid
licences and architecture differ — it ports *ideas* into a typed TS core plus a
Rust core. A concrete upstream file index from a fresh survey is kept in §3.4.

### 3.1 From iD — approachability

- Friendly preset cards with icons, categories and a search box →
  `src/core/presets.ts` (12 starter presets: roads, buildings, café, bench,
  tree, park, shop, city, route relation…) and `src/ui/panels.ts`.
- Field-driven tag editing (text/combo/select/checkbox/number) with human
  labels → `PresetField` and the Tags tab.
- Simple click-to-add node / click-click-click-double-click way workflow →
  `src/ui/map.ts` `finishDrawing()` / `cancelDrawing()`.
- Data-driven keyboard shortcut registry and help dialog →
  `src/core/shortcuts.ts`, `showHelp()`.
- Imagery template tokens (`{z} {x} {y} {-y} {s} {r} {key}`) and direct tile
  URLs → `src/imagery/sources.ts::tileUrl()`.

### 3.2 From Rapid — QA-first workflow

- Validation issues surfaced immediately, clickable to select and zoom →
  `src/core/validation.ts` + Validation panel in `src/ui/panels.ts`.
- Fast iteration and "make a reviewable edit" mindset → upload review dialog
  with comment/source/imagery before any network write.
- Curated, legal imagery catalogue with explicit attribution and terms links.

### 3.3 From JOSM — depth / enterprise features

- Typed OSM data model (node/way/relation, version, changeset, user metadata) →
  `src/core/types.ts`, `src/core/graph.ts`.
- Snapshot-based undo/redo with labels and a stable server baseline →
  `src/core/history.ts`.
- Topology-aware delete (orphan nodes, empty relations), split way at node,
  merge ways, duplicate offset → `src/core/operations.ts`.
- Relation member editing (add by ID, remove, change role) → Tags panel +
  `showAddMember()` modal.
- Search with tag equality/type/id and boolean operators → `src/core/search.ts`.
- Extensive validation rules and severity levels → 11 rules in
  `src/core/validation.ts` (list in §7).
- API/XML correctness: optimistic locking via `version`, 409 conflicts,
  `if-unused` deletes, diffResult reconciliation → `src/core/xml.ts`,
  `src/api/client.ts`.

### 3.4 Upstream file index from the reference-repository surveys

Three explore agents surveyed the local checkouts (2026-11-28). Below is the
highest-value reading list, grouped by the idea QuickEdit borrowed. Treat it as
a **research index for the remaining roadmap**, not as code to copy verbatim —
the licences differ (iD/Rapid ISC, JOSM GPL-2.0-or-later, QuickEdit
GPL-3.0-or-later).

#### iD — `/home/user/iD` (ISC, © iD Contributors)

- **Graph, immutable entities, undo:** `ARCHITECTURE.md`,
  `modules/core/graph.ts`, `modules/core/history.ts`,
  `modules/core/difference.ts`, `modules/core/tree.ts`,
  `modules/osm/abstract-entity.ts`, `modules/osm/node.ts`,
  `modules/osm/way.ts`, `modules/osm/relation.ts` → our
  `src/core/{graph,history,types}.ts`; `difference.ts` is the model if we ever
  replace snapshot history with fine-grained diffs.
- **Actions as pure graph-in/graph-out functions:** `modules/actions/change_tags.ts`,
  `change_preset.ts`, `split.ts`, `delete_node.ts`, `index.ts` → our
  `src/core/operations.ts` + `EditorState.perform()`.
- **Schema-driven presets/fields:** `modules/presets/index.ts`, `preset.ts`,
  `field.ts`, `collection.ts`, `modules/ui/fields/`, `modules/ui/form_fields.js`;
  upstream schema package `@openstreetmap/id-tagging-schema` (in
  `package.json`) → our hand-written starter set in `src/core/presets.ts`.
  Importing that schema is the obvious way to scale to full iD coverage.
- **UI/panel composition:** `modules/ui/sidebar.js`, `inspector.js`, `pane.js`,
  `section.js`, `modules/ui/panels/`, `panes/`, `sections/` → our single
  `src/ui/panels.ts` (a future refactor could split it the same way).
- **Tagging workflow:** `modules/ui/entity_editor.js`,
  `sections/feature_type.js`, `sections/preset_fields.js`,
  `sections/raw_tag_editor.js`, `preset_list.js`, `field.js` → our Tags tab.
- **Validation:** `modules/core/validator.js`,
  `modules/core/validation/models.ts`, `modules/validations/index.ts`,
  `validations/mismatched_geometry.js`, `modules/ui/panes/issues.js`,
  `sections/validation_issues.js` → our `validation.ts` + Validation panel.
- **Imagery:** `data/imagery.json`, `data/manual_imagery.json`,
  `scripts/build_data.js`, `modules/ui/sections/background_list.js`,
  `panels/background.js`, `attribution.js`, `services/mapillary.ts` → our
  `src/imagery/sources.ts`. If imagery data is ever copied, preserve each
  entry's `terms_text`/`terms_url` (rendered by `attribution.js`).
- **Shortcuts/modes/operations:** `data/shortcuts.json`,
  `modules/util/keybinding.ts`, `ui/cmd.ts`, `ui/shortcuts.js`,
  `ui/panes/help.js`, `modules/modes/`, `modules/operations/` → our
  `shortcuts.ts` and editor bootstrap.
- **Licences:** `LICENSE.md` (ISC); third-party licences listed in `README.md`
  (D3 BSD-3, CLDR, editor-layer-index CC-BY-SA 3.0, Font Awesome CC-BY 4.0,
  Maki/Temaki CC0, Röntgen CC-BY 4.0, Mapillary JS MIT, iD Tagging Schema ISC,
  NSI BSD-3, osm-community-index ISC).

#### Rapid — `/home/user/rapid` (v2.5.7, ISC, © Rapid Contributors)

- **QA engine (the headline idea to port next):**
  `modules/core/ValidationSystem.js` — separate `base`/`head` caches distinguish
  issues that were fixed from issues newly introduced; `requestIdleCallback`
  queue with provisional retry; ignore/resolve sets; severity overrides via
  URL params (`validationError`/`ValidationWarning`/`Disable`);
  `validated`/`focusedIssue` events → directly relevant to the conflict/QA UX
  gap in §9/§10.
- **Rule authoring:** `modules/validations/index.js`, `missing_tag.js`,
  `unsquare_way.js` — a rule is `validationX(context)` returning `{type,
  severity, entityIds, message, reference, dynamicFixes}`.
- **Issue/fix model:** `modules/core/lib/ValidationIssue.js`,
  `ValidationFix.js` — deterministic IDs/keys, extent, localized messages,
  auto-fix arguments, automatic "ignore" fix → model for clickable fixes in
  our Validation panel.
- **Upload gate:** `modules/ui/commit_warnings.js` (errors block commits,
  warnings shown except `help_request`) and `modules/ui/UiValidatorStatus.js`
  (footer chips) → enhance our upload modal before Alpha/Beta.
- **QA browser UI:** `modules/ui/panes/issues.js`,
  `sections/validation_issues.js`, `validation_options.js`,
  `validation_rules.js`, `validation_status.js`, `entity_issues.js`,
  `detection_inspector.js`, `keepRight_editor.js`.
- **External QA services:** `modules/services/KeepRightService.js`,
  `OsmoseService.js`, `MapRouletteService.js`, `modules/osm/qa_item.js`,
  `data/qa_data.json` (rule metadata, colours, localized blurb templates) →
  candidates for the extensibility roadmap.
- **Data model:** `modules/core/EditSystem.js` (base/stable/staging snapshots,
  transactions, `stablechange`) and `modules/core/lib/Graph.js` (shared `_base`
  plus cloned `_local` layers) — conceptually the same split as our
  `History.base` + `EditorState.graph`.
- **Imagery:** `modules/core/ImagerySystem.js`,
  `modules/core/lib/ImagerySource.js`, `data/imagery.json`,
  `data/manual_imagery.json`, `sections/background_list.js`,
  `background_offset.js`, `background_display_options.js` → imagery offsets
  are a missing feature worth adding.
- **Presets:** `modules/core/PresetSystem.js`, `core/lib/Preset.js`,
  `data/preset_overrides.json` (merges upstream id-tagging-schema assets with
  local overrides) → pattern for our planned preset extensibility.
- **Rapid-specific extensibility:** `modules/core/RapidSystem.js`,
  `lib/RapidDataset.js`, `services/OvertureService.js`, `PMTilesService.js`,
  `PhotoSystem.js`, `services/{Mapillary,Kartaview}Service.js` → reference for
  plugin/service architecture. UI convention: class-based `UiX` components
  with `render($parent)` (e.g. `UiSidebar.js`, `UiInspector.js`).
- **Licences:** `LICENSE.md` (ISC); translations also ISC per `CONTRIBUTING.md`;
  no separate NOTICE file. Attribution rendered by `modules/ui/UiAttribution.js`;
  icon sprites built from Maki/Temaki/FontAwesome/Mapillary sources (see
  `dist:svg:*` scripts in `package.json`).

#### JOSM — `/home/user/josm` (GPL-2.0-or-later; Apache-2.0 portions imply GPL-3 when combined)

- **Data model:** `src/org/openstreetmap/josm/data/osm/OsmPrimitive.java`,
  `Node.java`, `Way.java`, `Relation.java`, `RelationMember.java`,
  `DataSet.java`, `TagMap.java`, plus `visitor/`, `event/`, `history/` and
  interfaces `IPrimitive.java`/`INode.java`/`IWay.java`/`IRelation.java` → the
  depth we mirrored in `src/core/types.ts`/`graph.ts`.
- **Command pattern / undo:** `command/Command.java` (`execute`/`undo` with
  snapshot `save()`), `AddCommand.java`, `DeleteCommand.java`,
  `ChangeCommand.java`, `MoveCommand.java`, `SequenceCommand.java`,
  `data/UndoRedoHandler.java`, `actions/UndoAction.java`,
  `RedoAction.java` → our `History` and `EditorState.perform()`.
- **Validation:** `data/validation/OsmValidator.java`, `Test.java`,
  `TestError.java`, `Severity.java`, `ValidationTask.java`,
  `tests/MapCSSTagChecker.java`, `tests/MultipolygonTest.java`, and the MapCSS
  rule files in `resources/data/validator/*.mapcss` → our rule engine; MapCSS
  is the long-term route to JOSM-equivalent rule coverage.
- **Relation editing:** `gui/dialogs/relation/GenericRelationEditor.java`,
  `RelationTree.java`, `RelationTreeModel.java`, `sort/RelationSorter.java`,
  `command/ChangeMembersCommand.java`, `data/osm/MultipolygonBuilder.java` →
  our current add/remove/role UI is minimal; this is the upgrade path.
- **Filters/search:** `data/osm/Filter.java`, `FilterMatcher.java`,
  `FilterModel.java`, `FilterWorker.java`, `data/osm/search/SearchCompiler.java`,
  `gui/dialogs/FilterDialog.java`, `gui/autofilter/AutoFilter.java` → the
  Alpha-blocker "advanced filters/batch operations" work in §10.
- **Actions/map modes:** `actions/JosmAction.java`, `actions/mapmode/MapMode.java`,
  `DrawAction.java`, `SelectAction.java`, `actions/search/SearchAction.java` →
  our tool state machine in `src/ui/map.ts`.
- **Presets/tagging:** `gui/tagging/presets/TaggingPresetReader.java`,
  `TaggingPreset.java`, `TaggingPresetSelector.java`,
  `resources/data/defaultpresets.xml`, `tagging-preset.xsd`,
  `resources/images/presets/` → another source for scaling our preset set.
- **Imagery/tiles:** `data/imagery/ImageryInfo.java` (attribution fields),
  `ImageryLayerInfo.java`, `AbstractWMSTileSource.java`,
  `TMSCachedTileLoader.java`, `io/imagery/ImageryReader.java`,
  `WMSImagery.java`, `gui/layer/imagery/` → WMS support and attribution model.
- **OSM I/O reference:** `io/OsmReader.java`, `OsmWriter.java`, `OsmApi.java`,
  `OsmChangeReader.java`, `OsmChangeBuilder.java` → cross-check for our
  `src/core/xml.ts` and `src/api/client.ts` (especially conflict semantics).
- **Licences:** `LICENSE` (GPL-2.0-or-later), `CONTRIBUTION`, `README`
  (Apache/LGPL/MIT/BSD/0BSD portions; images PD/CC0); full texts in
  `gpl-2.0.txt`, `gpl-3.0.txt`. Attribution fields live in `ImageryInfo.java`.

---

## 4. Architecture and runtime data flow

```
index.html + src/landing/     → landing page, "Open editor" button
editor.html + src/editor/main.ts → bootstrap, wiring, status bar, shortcuts
        │
        ├── src/ui/map.ts          Leaflet + SVG overlay; tools; imagery switching
        ├── src/ui/panels.ts       presets | tags | validation | changes | layers
        ├── src/ui/modals.ts       auth | help | upload | conflict | confirm
        │
        ├── src/core/*             EditorState → Graph + History + validation
        ├── src/wasm/bridge.ts     dynamic Rust/WASM load with TS fallback
        ├── src/api/*              OSM API v0.6 + OAuth2 PKCE (all network I/O)
        └── crates/quickedit-core/ geometry | diff | validation | XML | wasm exports
                                   ↓ HTTPS
                        openstreetmap.org / master.apis.dev.openstreetmap.org
```

**Design principles** (from `ARCHITECTURE.md`): typed graph + immutable history;
actions not ad-hoc mutation; validation as a first-class citizen; presets/fields;
explicit network boundary; no server of our own.

**Runtime flow for an edit:** map click → `EditorState.perform(label, mutation)`
→ clone pre-state → operation mutates graph → `History.record(before, label)` →
`validate()` → `notify()` → subscribers (map redraw, status, panels, debounced
autosave). Undo/redo swap `state.graph` with a stored snapshot and clear the
selection. Upload → `computeChanges(base, graph)` → review modal →
`OsmApiClient.commit()` → `applyDiffResult()` → `acceptServerState()` resets the
baseline and history.

---

## 5. Research findings — OSM API, OAuth2 and imagery

These conclusions came from documentation research and are encoded in the code;
authoritative sources are listed so they can be re-checked.

### 5.1 OAuth 2.0 (verified against OSM Wiki / RFC 7636)

- OSM supports **Authorization Code** and **Authorization Code with PKCE**.
  Single-page apps are *not* confidential clients → PKCE with **no client
  secret** is the correct flow. JOSM's own
  `src/org/openstreetmap/josm/data/oauth/OAuth20Authorization.java` uses the
  same S256 construction (`BASE64URL(SHA256(ASCII(verifier)))`).
- Production: authorize `https://www.openstreetmap.org/oauth2/authorize`,
  token `https://www.openstreetmap.org/oauth2/token`, API
  `https://api.openstreetmap.org/api/0.6`.
- Development: `https://master.apis.dev.openstreetmap.org` for all three. Dev
  accounts are a **separate database** from production.
- Scope `write_api` modifies the map; `read` is paired with it in QuickEdit as
  `read write_api`. Other scopes exist (`read_prefs`, `write_notes`,
  `write_diary`, `write_gpx`, `openid`, …) but are not needed.
- Token endpoint requires **`application/x-www-form-urlencoded`** — JSON bodies
  and query parameters do not work. QuickEdit uses `URLSearchParams`.
- Redirect URIs must be HTTPS (or `http://127.0.0.1`), and must match the
  registered URI exactly; PKCE applications leave "Confidential application"
  unchecked.
- Server metadata is available at `/.well-known/oauth-authorization-server`.
- Access tokens currently do not expire automatically on OSM, but QuickEdit
  still supports `expires_in` and `refresh_token` when supplied.
- Sources: https://wiki.openstreetmap.org/wiki/OAuth ,
  https://wiki.openstreetmap.org/wiki/OAuth/examples ,
  https://www.openstreetmap.org/.well-known/oauth-authorization-server

### 5.2 OSM API v0.6 / osmChange (verified against OSM Wiki)

- Optimistic locking: each element carries `version`; a mismatch returns **409
  Conflict**. Clients must keep the version from the data they downloaded.
- Changeset lifecycle: `PUT /api/0.6/changeset/create` (body `<osm><changeset>`
  with tags such as `comment`, `source`, `created_by`), `POST
  /api/0.6/changeset/{id}/upload` (osmChange XML), `PUT
  /api/0.6/changeset/{id}/close`.
- osmChange root `<osmChange version="0.6" generator="…">` with sections
  **`<create>`, `<modify>`, `<delete>`** (there is no `<update>` section).
- `modify` is **replacement**, not merge: the whole element (all tags, all `nd`
  refs) must be sent.
- A `<delete>` block may carry `if-unused="true"` so deletes of objects still
  referenced are skipped instead of failing the whole atomic upload.
- New objects use **negative placeholder IDs**; placeholders in ways/relation
  members are substituted by the server. Forward references to placeholders are
  not permitted.
- Upload is atomic; processing stops at the first error. Limits are reported by
  `/api/capabilities` (`maximum_elements`, `waynodes/maximum`). 429 means rate
  limiting; 413 means bbox/size exceeded.
- Response is `<diffResult>` with `old_id`, `new_id`, `new_version` per element;
  clients must adopt the returned IDs and versions (this is how negative IDs
  become real ones).
- Sources: https://wiki.openstreetmap.org/wiki/API_v0.6 ,
  https://wiki.openstreetmap.org/wiki/OsmChange ,
  https://wiki.openstreetmap.org/wiki/API_v0.6/DTD

### 5.3 Imagery legality (verified against OSM Wiki / provider terms)

- General rule: only trace from sources with explicit OSM permission, a
  compatible licence, or out of copyright; record `source` / `imagery_used` in
  the changeset. https://wiki.openstreetmap.org/wiki/Using_aerial_imagery
- **Esri World Imagery**: Esri grants OSM mappers the right to trace and
  validate edits; attribution is recommended in `source`/`imagery_used`. For
  non-OSM commercial use other terms apply.
  https://wiki.openstreetmap.org/wiki/Esri
- **EOX Sentinel-2 Cloudless 2024**: CC BY-NC-SA 4.0 mosaic from Copernicus
  Sentinel data; EOX explicitly permits OSM tracing with attribution. The OSM
  wiki lists the iD/JOSM TMS template
  `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg`;
  QuickEdit uses the `GoogleMapsCompatible/{z}/{y}/{x}.jpg` variant already
  present in iD/JOSM catalogues. Attribution must be in the changeset tag.
  https://wiki.openstreetmap.org/wiki/Sentinel-2 , https://cloudless.eox.at/
- **OpenAerialMap / HOT**: OIN images carry an explicit OSM exception — tracing
  for OSM does not have to comply with the selected CC licence; derived data is
  ODbL. https://wiki.openstreetmap.org/wiki/Vertical_Aerial_Photographs
- **MapTiler**: requires a user API key; attribution `© MapTiler ©
  OpenStreetMap contributors`. QuickEdit never ships a key; it reads
  `localStorage['quickedit.maptilerKey']`. https://www.maptiler.com/copyright/
- **Bing intentionally excluded**: its terms do not permit general OSM tracing.
- The client reads OSM `/api/0.6/capabilities.json` and extracts the imagery
  blacklist regexes (`policy.imagery.blacklist`) — enforcement in the Layers UI
  is still a to-do (§10).

---

## 6. Implemented modules — deep reference

### 6.1 `src/core/types.ts`
`Node`, `Way`, `Relation` unions; `ElementRef {type,id}`; `Tags`; `Bounds`;
`Change {action:'create'|'update'|'delete', element}`; factories `createNode`,
`createWay`, `createRelation`; identity helpers `elementKey`, `refKey`,
`displayName`.

### 6.2 `src/core/graph.ts`
In-memory dataset with maps by type, negative ID allocation (`nextId`), CRUD,
`wayNodes`, `isClosed`, `parentWays`, `parentRelations` (including through ways),
`bounds`, `clone`, `toArray`/`Graph.from`.

### 6.3 `src/core/history.ts`
`base` graph (server truth), `past`/`future` snapshot stacks (limit 200),
`record(before,label)`, `undo(current)`, `redo(current)`, `accept(base)` after
upload, `changes(current)` producing create→update→delete, `isChanged`,
`changedRefs`, `onChange`.

### 6.4 `src/core/operations.ts`
`addNode`, `moveNode`, `addWay`, `addArea` (auto-closes ring), `setTag` (empty
value deletes), `setTags` (trim/filter empties), `deleteElement` (recursive
reference cleanup: ways with <2 nodes and empty relations are removed),
`addRelation`, `addRelationMember` (requires member to exist),
`removeRelationMember`, `splitWay` (interior node, copies tags/version/changeset
to two new ways), `mergeWays` (four endpoint-orientation cases),
`duplicateElement` (offset copy), `isReferenced`, `keyOf`.

### 6.5 `src/core/state.ts` — `EditorState`
Single source of truth: `graph`, `history`, `selection` (`Set` of `type/id`
keys), `tool`, `issues`, `bounds`, subscriber/message listener sets.
`perform()` clones before, mutates, records, validates, notifies. `undo()`/
`redo()` swap graphs and clear selection. `replaceAll()` merges downloaded
elements into the working copy as one undoable step. `acceptServerState()`
resets baseline/history. `serialize(view)`/`restore()` implement v1 autosave
snapshots (`graph`, `base`, `view`, `savedAt`).

### 6.6 `src/core/xml.ts`
`DOMParser`-based `parseOsmXml` (rejects parser errors and non-`<osm>` roots),
metadata capture (version/changeset/timestamp/user/uid/visible), `elementToXml`
(7-decimal coordinates), `serializeOsmChange` with correct sections and
`if-unused`, `serializeChangesetTags`, `serializeOsmDocument` (local export),
`parseDiffResult`, `applyDiffResult` (remaps negative IDs in ways and relation
members; adopts `new_version`), `escapeXml`.

### 6.7 `src/api/oauth.ts` — `OAuth2`
PKCE/S256: 48-byte base64url verifier, 24-byte state, SHA-256 challenge,
`sessionStorage['quickedit.oauth.flow']` with endpoint/redirect/timestamp.
`startLogin()` redirects; `handleCallback()` validates state, strips
code/state/error from the URL with `replaceState` (prevents replay), exchanges
the code via form-urlencoded POST. `refresh()` supports `refresh_token`. Tokens
live in `sessionStorage` by default; "remember me" moves them to `localStorage`
and clears the other store. Client ID, endpoint and remember flag are in
`localStorage`. `logout()` clears both stores. 30-second expiry skew.

### 6.8 `src/api/client.ts` — `OsmApiClient`
All network I/O. `request()` adds `Bearer` auth when required, retries twice
with exponential backoff, honours `Retry-After` on 429 (capped 30s), maps 409 on
`/upload` to `OsmConflictError` with parsed diffResult, and wraps other failures
in `OsmApiError` with status/body. Methods: `downloadMap` (bbox area guard
0.25°², 7-decimal `minLon,minLat,maxLon,maxLat`), `downloadElement` (+`/full`),
`downloadMany`, `getCapabilities` (limits/status/imagery blacklist), `getUser`,
`getChangeset`, `createChangeset` (injects `created_by=QuickEdit`),
`uploadChanges`, `closeChangeset`, `commit()` (close in `finally` so a close
failure never hides a successful upload).

### 6.9 `src/wasm/bridge.ts` + `crates/quickedit-core/`
WASM exports: `version`, `haversineMeters`, `wayLengthMeters`,
`polygonAreaSquareMeters`, `diffJson`, `diffSummaryJson`, `validateJson`,
`osmChangeXml`, `changesetXml`, `parseOsmXml`, `escapeXml`. Rust modules mirror
TS: `geometry.rs`, `osm.rs`, `diff.rs`, `validation.rs`, `xml.rs`, `wasm.rs`.
`initCore()` dynamically imports `dist/wasm/quickedit_core.js` and every helper
falls back to TS on failure. `computeChanges()` (the diff used by the UI) runs
in Rust when available.

### 6.10 `src/ui/map.ts`
Leaflet map with custom SVG overlay (nodes, ways, area fills and invisible hit
lines). Tools: select/move nodes, node, line, area, delete; double-click or
Enter finishes a line/area; Esc cancels; split way at selected node; fit to
data; imagery selection with attribution and retina/subdomain expansion;
callbacks `onMessage`, `onImageryUsed`, `onElementCreated` (so a pending preset
can be applied to a newly created object). Pointer-event CSS overrides make
`.qe-node` and `.qe-way-hit` clickable.

### 6.11 `src/ui/panels.ts`
Sidebar tabs. Presets: search with focus/cursor preservation, geometry filtering
(node/way/area/relation). Tags: element header, preset fields, raw tag rows,
add/remove, member role editing, add-member button, geometry facts (length/area
via WASM). Validation: issue list with click-to-select/zoom. Changes: diff list,
download/import/export/discard/upload actions, core backend label. Layers:
imagery catalogue plus MapTiler key input.

### 6.12 `src/ui/modals.ts`
Generic accessible modal (Escape/backdrop close, focus first control).
`showHelp` builds a shortcut grid from the registry. `showAuth` collects client
ID, endpoint and remember-me. `showUpload` counts creates/updates/deletes and
collects comment/source/imagery checkboxes. Also `showAccount`,
`showUploadSuccess`, `showConflict`, `showError`, `showConfirm`, `showAddMember`.

### 6.13 `src/editor/main.ts`
Wires everything: status bar, tool buttons, undo/redo, search (with Enter/Shift
+Enter cycling), theme toggle, account menu, autosave (500 ms debounce),
import/export file pickers, bbox download, upload flow including conflict modal,
keyboard shortcuts (`V N L A Z Shift+Z S F T E C B D + - ? Enter Esc Del`), OAuth
callback handling on startup and core init.

---

## 7. Validation rules currently implemented

Eleven rules in `src/core/validation.ts`, each returning `Issue {id, severity,
message, detail?, refs}` with severity `error | warning | info`:

1. `invalidKeys` — empty/spaces/>255 chars/leading `=` tag keys (error).
2. `missingNodes` — ways referencing absent nodes, relations with absent members
   (error).
3. `shortWays` — fewer than two nodes, duplicate consecutive node (error).
4. `orphanNodes` — unconnected, untagged nodes (warning).
5. `untaggedFeatures` — untagged ways/relations (warning).
6. `unclosedBuilding` — building ways without closed ring (warning).
7. `namedHighway` — major highways lacking name/ref (info).
8. `emptyRelations` (warning).
9. `suspiciousValues` — `none|unknown|fixme|todo` (info).
10. `deprecatedTags` — `created_by`, `tiger:county`, `source:ref` (info).
11. `edgeNodes` — nodes at downloaded bbox edge (info, bounds-aware).

Rust has parallel validation rules in `crates/quickedit-core/src/validation.rs`.

---

## 8. Bug ledger — root cause → fix → file

Keep this to avoid regressions; each is covered by a test or a manual check.

| # | Symptom | Root cause | Fix / file |
| - | ------- | ---------- | ---------- |
| 1 | Upload XML would be rejected by OSM | TS serializer emitted `<update>` | Map internal `update` action to `<modify>` section in `src/core/xml.ts` |
| 2 | Relation members serialized with wrong key | Rust `Member` used `ref_id` | `#[serde(rename = "ref", alias = "ref_id")]` in `crates/quickedit-core/src/osm.rs` |
| 3 | `wasm-pack` failed: `wasm-validator ... bulk memory ... --enable-bulk-memory` | `wasm-opt` incompatible with generated module | `[package.metadata.wasm-pack.profile.release] wasm-opt = false` in `Cargo.toml` |
| 4 | `TypeError: Cannot convert 42 to a BigInt` calling Rust `osmChangeXml` | Export takes `i64` → wasm-bindgen expects `bigint` | Bridge passes `BigInt(changesetId)` in `src/wasm/bridge.ts` |
| 5 | WASM package loaded from `/assets/wasm/...` (404) in built app | Dynamic import resolved relative to the JS chunk | Resolve `new URL(..., document.baseURI ?? location.href)` |
| 6 | Typecheck: `select()` called with an object, not an array | API expects `ElementRef[]` | Map click handlers now call `state.select([{type,id}])` |
| 7 | Search with `amenity=cafe \| amenity=bench` returned nothing | Lexer only accepted `\|\|` / `&&`, not single `\|` / `&` | Extended regex and token mapping in `src/core/search.ts` |
| 8 | `clean` did not remove `*.tsbuildinfo` | Script treated patterns as literal paths | Glob expansion added to `scripts/clean.mjs` |
| 9 | Undo/redo unit test recorded wrong pre-state | Test used post-mutation graph as `before` | Test now clones before mutating (`tests/history.test.ts`) |
| 10 | Unused imports / missing Node types blocked typecheck | `inBounds`, `applyPreset`, `issu esFor`, `deleteElement` unused; `__dirname` in Vite config | Removed imports; rewrote `vite.config.ts` with `fileURLToPath(import.meta.url)`; added `@types/node` |
| 11 | SVG overlay nodes not clickable | Leaflet SVG overlay had `pointer-events: none` | `.qe-node { pointer-events: all }`, `.qe-way-hit { pointer-events: stroke }` in `src/styles/editor.css` |
| 12 | Development dependency advisories (6) | Vitest 2 / Vite 6 chain | Upgraded Vitest to `^5.1.2` → `npm audit` clean |
| 13 | `wasm-pack` warned "no LICENSE file(s)" in crate | Crate directory lacked licence file | Copied root `LICENSE` to `crates/quickedit-core/LICENSE` |
| 14 | Sidebar input lost focus/caret after re-render | `render()` replaced all HTML | Preserve `activeElement.id` and `selectionStart`, restore focus/caret |
| 15 | `window.open` in a modal action broke the handler type | Action callback must return `void` | Wrapped in a block body in `src/ui/modals.ts` |

---

## 9. Verification evidence

Commands run and results:

- `npm install` → 98 packages, `npm audit` initially 6 advisories → after
  Vitest upgrade **0 vulnerabilities**.
- `npm test` → 7 files / **24 tests passed**
  (`graph`, `history`, `operations`, `xml`, `search`, `oauth`, `api`).
- `npm run test:rust` → **14 tests passed** (diff 3, geometry 2, osm 3,
  validation 2, xml 3).
- `npm run typecheck` → clean.
- `npm run build` → `dist/{index.html,editor.html,assets/…,wasm/…}` (~1.5 MB).
- `npm run build:wasm` → `public/wasm/{quickedit_core.js,.wasm,.d.ts,…}`.
- Clean/rebuild cycle: `npm run clean` → `npm run build` → `npm run build:wasm`
  → `npm run build` all succeeded.
- Direct Node WASM smoke test: `version()`, `diffJson`, relation diff,
  `osmChangeXml(changes, 42n)`, `parseOsmXml`, `validateJson` all produced
  correct output.
- Headless Chromium (`--remote-debugging-port=9222`, served via
  `python3 -m http.server --directory dist`): console reported
  `QuickEdit core: wasm / experimental`; node creation updated counters; preset
  applied `amenity=bench`; line drawing worked; undo reduced object count;
  upload opened the sign-in dialog.
- `git status --short` clean; `git log -1` → `aca05e8`.

### Integration gaps discovered during this knowledge-base pass

1. **Closed in the 2026-11-29 backend overhaul:** the OSM API client now
   imports OSM parsing and changeset serializers through the shared
   TypeScript/Rust bridge, with the TypeScript implementation retained as a
   fallback.
2. **Closed in the 2026-11-29 backend overhaul:** editor validation now runs
   through the bridge. Rust accepts the same optional map bounds, and the
   editor revalidates after WASM initialization. Regression tests were added;
   they still need a fresh CI run.
3. **Closed in the follow-up UI pass:** the Layers panel filters imagery
   URLs against the OSM capabilities blacklist when the endpoint is available.
4. **Closed in the follow-up UI pass:** the map restores the dedicated view
   position saved on map movement, falling back to the autosave snapshot.

The implementation and regression tests are committed, but source changes
are not proof of a passing build or a live OSM API round-trip.
---

## 10. Remaining work / next moves (prioritised)

### Alpha blockers
1. **Live round-trip:** register an OAuth app on
   `https://master.apis.dev.openstreetmap.org/oauth2/applications/new` (redirect
   = editor URL, no secret, scopes `read write_api` + `write_api`), create a dev
   account, paste the client ID into the Sign-in dialog, download a tiny bbox,
   edit one object, upload, re-download and confirm. This closes the last
   "login/edit/submit/pull/push" checkbox.
2. **Conflict UX:** exercise live 409 and improve beyond "download latest and
   re-apply manually"; show which objects conflict with versions.
3. Confirm imagery policy behaviour against both production and development API
   capabilities; the UI filter is best-effort if the capabilities request fails.
   
The JOSM-style search filters and batch tag/delete actions are already implemented
and marked complete in `ROADMAP.md`.

### Beta
- GeoJSON import/export (OSM XML import/export + autosave already done).
- Plugin API and preset/imagery extensibility.
- WCAG 2.2 AA audit, translations, tutorials.
- Field testing, opt-in telemetry-free logs.
- Performance for >100k objects (SVG overlay needs virtualization/canvas).

### Final / 1.0
- Stable API/data format and semantic versioning.
- Security review of OAuth flow and XML handling.
- Reproducible builds, full docs, community governance and maintainers.

> This is hours-to-days (and community-weeks) of work. Announce stages with
> tags only when their definitions of done are satisfied.

---

## 11. Conventions and working style

- TypeScript strict; no `any` where a typed alternative exists. All HTTP in
  `src/api/client.ts`; UI never calls `fetch`.
- All graph mutations through `EditorState.perform()` or
  `src/core/operations.ts`, otherwise undo/redo breaks.
- Keep TS and Rust behaviour in sync (diff, XML, validation); TS fallback must
  always work. After Rust changes: `cargo fmt`, `npm run check:wasm`,
  `npm run build:wasm`, then `npm run verify`.
- CSS: tokens from `src/styles/tokens.css`; violet primary, rounded friendly
  controls; avoid green/pink as the main scheme.
- Escape untrusted strings before `innerHTML` (`escapeHtml` helpers in
  `panels.ts` and `modals.ts`).
- Tests: `tests/*.test.ts` with jsdom where DOM APIs are used; add a test for
  every bug fix. Rust tests live in `#[cfg(test)]` modules.
- No credentials or secrets in the repo. The OAuth client ID is public but injected at build time (`VITE_OSM_CLIENT_ID` ← GitHub secret `OSM_CLIENT_ID`); users never type it. Custom IDs live under *Advanced options*.
- Commit incrementally with descriptive messages; **do not push or create
  remotes without explicit user permission**.

---

## 12. Commands cheat sheet

```bash
cd /home/user/QuickEdit
npm install
npm run dev                 # landing /, editor /editor.html
npm run verify              # typecheck + tests + rust tests + build
npm run build:wasm          # after Rust changes
npm run check:wasm
npm run schema:update        # refresh the vendored iD tagging schema and SVG assets
npm run clean               # dist/caches + public/wasm
npm run clean:dist
npm run clean:all           # also node_modules + Rust target
npm audit
```

The optional local A2A/MCP runtime has been retired. Its server code, client
configs and launch scripts are no longer part of the project; §14 retains a
historical record so old implementation decisions are not lost.

Serving a built copy: `python3 -m http.server 8123 --directory dist` then open
`http://127.0.0.1:8123/editor.html`.

---

## 13. Provenance / honesty note

This file consolidates: (a) the verified current repository state and all code
read during this session; (b) the original brief in `/home/user/a.tst`; (c)
documentation research on OSM OAuth2, API v0.6/osmChange and imagery terms
(sources in §5); (d) the bug ledger from the development session; and (e) a
fresh survey of the three local reference repositories (§3.4),
whose concrete file paths and licence/attribution notes are now written into
this document. Detailed transcripts of earlier subagent runs are not retained;
where a conclusion depends on memory rather than current code, it is marked as
such. When in doubt, re-read the file named in the index (§2) rather than
guessing.

---

## 14. Retired local A2A/MCP network (historical record)

> **Retired:** The optional local agent runtime was removed during the
> maintainability refactor. The `tools/agents/` source tree, `.mcp.json`,
> `opencode.json`, and `agents:*` npm scripts no longer exist. The old setup
> guide is preserved at `docs/retired-agent-network.md`; it is historical only
> and must not be used as setup instructions.


The user asked for a zero-cost network in which Claude, ChatGPT, llama.cpp and
other agents can cooperate and help maintain QuickEdit. The conclusion reached:
**A2A is agent-to-agent coordination; MCP is tool/context access.** They are
complementary. This machine has 4 cores, 15 GB RAM, no GPU and ~303 GB free, so
Kimi K3 (~528-610 GB GGUFs) is impossible locally; a 7-9B Q4_K_M coder model is
the realistic optional model. No paid API is required.

### 14.1 What was built

- `tools/agents/mcp_server.py` — FastMCP server (stdio + Streamable HTTP) with
  `quickedit_summary`, `quickedit_roadmap`, `quickedit_doc`, `repo_status`,
  task create/list, agent registry join/list, `verify_project`, `search_web`
  (DuckDuckGo → Bing HTML fallback) and `fetch_webpage`.
- `tools/agents/agent_server.py` — four real A2A 1.0 endpoints using `a2a-sdk`:
  planner (9211), builder (9212), reviewer (9213), researcher (9214). Each
  publishes an Agent Card with capability tags from `capabilities.py`, uses
  JSON-RPC transport, emits Task/Status/Artifact events and has `/health`.
- `tools/agents/common.py` — shared queue, atomic claims, artifacts, registry
  and repository helpers. State lives in `.quickedit/` (git-ignored).
- `tools/agents/orchestrator.py` — one-cycle or continuous loop. It plans from
  unchecked `ROADMAP.md` items, delegates by capability tag (registered agents
  first), runs the reviewer's `npm run verify`, reopens failures and writes a
  cycle report. **It never edits source, commits or pushes.**
- `tools/agents/llm.py` — optional OpenAI-compatible adapter. With no env vars
  the agents use deterministic offline brains; with `QUICKEDIT_LLM_BASE_URL`
  and `QUICKEDIT_LLM_MODEL` they use a local llama.cpp/Ollama model.
- `tools/agents/launch.py` + `npm run agents:up` — starts the whole network,
  waits for `/health` before delegating and restarts crashed children.
- `opencode.json` and `.mcp.json` — MCP client config for OpenCode/Claude Code.
- `tools/agents/config/opencode.local-model.example.json` — V2 custom-provider
  example (`providers` key, `@opencode/ai/providers/openai-compatible`).
- `tools/agents/README.md` — setup, join protocol, safety boundary and limits.
- `tools/agents/tests/test_network.py` — 7 offline tests for queue, claims,
  Agent Cards, routes, routing, HTML stripping and URL scheme refusal.

### 14.2 Join protocol

Any person or AI can implement an A2A endpoint, publish an Agent Card and call
MCP `agent_join(name, url, tags, description)` (or write a JSON card into
`.quickedit/a2a-registry/`). Capability tags live in `capabilities.py`; the
orchestrator prefers role-named cards, then tag matches, then built-ins. A human
can create work with MCP `agent_task_create(...)` or by dropping a task JSON in
`.quickedit/a2a-queue/`. Hand-offs carry paths and short artifacts, not files.

### 14.3 Verification evidence

- `tools/agents/.venv/bin/python -m unittest discover -s tools/agents/tests -v`:
  **7/7 passed** after fixing a test-order assumption and the routing preference.
- Live localhost smoke: MCP server started on 9275; four A2A cards served at
  `/.well-known/agent-card.json`; OpenCode-style `create_client()` resolved a
  card and received a `Task` with `TASK_STATE_COMPLETED` plus an artifact path.
- Orchestrator cycles produced plan → proposal → review artifacts in
  `.quickedit/a2a-artifacts/`; a task reached `reviewed` with `npm run verify`
  evidence. A first routing bug sent review to the builder because `npm-verify`
  was a shared tag; fixed by preferring role-named cards.
- A later startup race let the orchestrator call a reviewer before its HTTP
  server bound; `launch.py` now waits for `/health` and restarts crashed children.
- Live A2A researcher query returned 5 sources and fetched page text without an
  API key (DuckDuckGo was challenged, Bing fallback worked).
- Port collision: 9101 was occupied by an unrelated listener on this host;
  built-ins moved to 9211-9214 and MCP to 9275.
- MCP dependency pin matters: `mcp` 2.x renamed `FastMCP` to `MCPServer`;
  `requirements.txt` pins `mcp>=1.20,<2`.

### 14.4 Honest limits

The offline agents analyse code and write proposals; they do not apply patches,
push commits or perform the live OSM OAuth round-trip. A small local model adds
summarisation, not reliability. Keep the human approval gate. Exposing these
localhost services publicly requires auth and a reverse proxy.


---

## 15. Alpha batch (2026-11-28, branch `alpha/built-in-signin-live-data`)

- **CI was red:** `quick-xml` 0.42 uses `&str` names and `normalized_value(XmlVersion)`; fixed in
  `crates/quickedit-core/src/xml.rs`, plus two clippy lints (`-D warnings` in CI).
- **Bug found:** `EditorState.replaceAll` merged downloads into the working graph but not the server
  baseline, so every downloaded object looked like a local *create*. Replaced by `mergeServerData`, which
  also back-fills undo/redo snapshots (`History.adoptServerElements`). Tests in `tests/history.test.ts`.
- **Sign-in:** client ID comes from `src/config.ts` (`VITE_OSM_CLIENT_ID` / `VITE_OSM_DEV_CLIENT_ID`),
  override in *Advanced options*. `.github/workflows/pages.yml` deploys with the `OSM_CLIENT_ID` secret.
- **Live data:** `src/editor/liveData.ts` (zoom ≥ 16, remembers areas, splits boxes on "too many nodes").
- **Labels:** `src/ui/labels.ts` (ranked, collision-avoiding SVG labels) and a CARTO names-only reference
  overlay over aerial imagery (see `IMAGERY.md`).
- **Batch ops:** select all search matches, bulk tag edit, bulk delete (`editor.html` `#batchBar`).
- Still open: the live dev-API round-trip and conflict UX beyond "download latest". Rust XML/validation
  now use the shared bridge; the imagery blacklist and saved map-view restoration are implemented (see §9).

---

## 16. Backend overhaul (2026-11-29, branch ui/redesign-dark-mode)

This batch follows the original architecture and contributor conventions. The
original ARCHITECTURE.md was preserved and extended with backend contracts
rather than replaced.

### Implemented

- EditorState.perform() now mutates a working graph clone and commits only
  after the operation succeeds. Failed mutations cannot leave a partially
  changed live graph without a history entry; no-op edits do not create history.
- OSM API download/upload now uses the shared Rust/WASM bridge for OSM XML
  parsing and changeset XML serialization. TypeScript fallbacks remain
  available. Editor validation uses the bridge and reruns after WASM init.
- Rust validation accepts optional map bounds and mirrors TypeScript checks
  for invalid coordinates, missing references, invalid tag keys, untagged
  features, open buildings, unnamed major highways, suspicious/deprecated
  tags, relation types and edge-of-download nodes.
- Rust XML parsing rejects invalid roots, incomplete documents, missing or
  invalid IDs/references, malformed metadata, invalid coordinates, duplicate
  primitive IDs and unexpected primitive children. TypeScript checks match.
- Uploads read and cache OSM capabilities, then check changeset size, way
  node count, duplicate changes and object ID validity before opening a
  changeset.
- Successful upload responses are parsed strictly. Every create/modify must
  return a valid server ID and version; conflicting ID remaps are rejected.
- A network-ambiguous write is not blindly retried. Read requests can retry
  transient failures; a changeset-close failure is surfaced separately from
  a successful upload.
- Upload validation blocks errors that reference changed objects while
  allowing unrelated existing map issues.
- Added regression tests for state transaction atomicity, strict OSM XML
  parsing, upload retry behavior, cleanup reporting and server upload limits.

### Still open / not claimed complete

- A CI attempt on the first drawing-preview commit
  (`648c1340ccf44773908ff06d772f1734e4c153b8`) failed: TypeScript found a
  draft-rendering type mismatch, and `cargo fmt --check` reported formatting
  in the new Rust validation/XML/WASM code. The TypeScript mismatch and the
  reported rustfmt changes have since been corrected in follow-up commits;
  no fresh CI run has yet confirmed those fixes.
- Full `npm run verify`, Rust tests/clippy, WASM build and browser tests have
  not been observed passing on the current branch head. Earlier green checks
  referenced the pre-overhaul baseline and do not verify these changes.
- A live OAuth download/edit/upload/re-download cycle against the OSM
  development API has not been performed.
- Conflict UX still needs object-level version comparison and a guided
  rebase/re-apply flow.
- Imagery blacklist enforcement and saved map-view restoration remain open.
- Snapping/topology editing, relation-editing completeness, large-dataset
  performance, accessibility, GeoJSON, extension architecture and the rest
  of the Beta checklist remain separate work.
