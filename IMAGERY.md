# Imagery in QuickEdit

QuickEdit contacts imagery providers directly from your browser. It ships **no API keys** and **no proxy**. Always follow the provider's terms and record what you traced in the changeset `imagery_used` tag. The editor collects this automatically from the Layers panel and offers it as a checkbox in the upload dialog.

## Built-in sources

| Source | Best for | Terms / attribution |
| --- | --- | --- |
| **Esri World Imagery** | Global high-resolution aerial tracing | Tiles © Esri, Vantor, Earthstar Geographics and the GIS User Community. Check the [Esri terms](https://www.esri.com/en-us/legal/terms/full-master-agreement) for your jurisdiction before tracing. |
| **Esri World Topo Map** | Context and labels | Tiles © Esri — Esri, HERE, Garmin, FAO, NOAA, USGS and the GIS User Community. |
| **Sentinel-2 Cloudless (EOX)** | Consistent global satellite coverage | EOxCloudless by EOX IT Services GmbH, contains modified Copernicus Sentinel data 2024, CC BY-NC-SA 4.0. [Viewing terms](https://cloudless.eox.at/products/viewing); EOX explicitly allows tracing into OSM with attribution. |
| **NASA Night Lights (VIIRS)** | Settlement context, **not** road tracing | NASA EOSDIS GIBS / NOAA VIIRS, public domain. |
| **OpenStreetMap Standard** | Checking existing map data | © OpenStreetMap contributors. Respect the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/). |
| **CARTO Voyager / Positron** | Clean vector-style context | © OpenStreetMap contributors, © CARTO. |
| **OpenTopoMap** | Terrain and contours | Map data © OpenStreetMap contributors, SRTM; style © OpenTopoMap (CC BY-SA). |
| **HOT / OpenAerialMap** | Community aerial imagery | Imagery from OpenAerialMap contributors (CC BY 4.0); coverage is patchy but freely traceable with attribution. |
| **MapTiler Satellite** | Optional high-zoom satellite | Requires your own free API key. Enter it in **Layers → MapTiler key**; it is stored in `localStorage['quickedit.maptilerKey']` only on your device. |

Bing imagery is intentionally not bundled: its terms do not permit general OSM tracing.

## Attribution and legality

- Attribution is always shown in the bottom-right of the map and written into the changeset when you upload.
- Some sources disallow tracing in some contexts. If a provider's policy is unclear, do not trace from it.
- QuickEdit reads OSM's `/api/0.6/capabilities.json` imagery blacklist when available; blacklisted providers should not be used for tracing on that server.
- To add a source, edit `src/imagery/sources.ts` and include `id`, `name`, `url` template, `attribution` and `termsUrl`. Supported template tokens: `{z}`, `{x}`, `{y}`, `{-y}`, `{s}`, `{r}` and `{key}`.

## Troubleshooting

- **Blank tiles:** check the network tab for 403/429 responses; you may be rate-limited or offline. Switch to another source.
- **MapTiler does not load:** verify the key and that you selected *MapTiler Satellite* in Layers.
- **Stale tiles after switching:** hard-refresh the page; QuickEdit stores only your chosen source, not the tiles themselves.


## Reference label overlay (not imagery)

When an aerial or satellite background is active, QuickEdit can draw a names-only
overlay (town, street and place names) so mappers can orient themselves. The tiles
come from CARTO's `dark_only_labels` basemap, which is rendered from OpenStreetMap
data (© OpenStreetMap contributors, © CARTO). It contains no imagery, is never
added to the changeset's `imagery_used` tag, and can be switched off in
*Layers → Map data & names*. Tile requests go to `basemaps.cartocdn.com`.
