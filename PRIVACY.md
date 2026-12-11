# Privacy

QuickEdit is a static browser application. It has no application server, user database, edit-sync service, analytics, telemetry, advertising or error-reporting endpoint.

## Where data goes

- **Working data stays in your browser.** Downloaded OSM objects, the current working graph, the last downloaded baseline and editor preferences stay in browser memory and `localStorage` on your device. The graph and baseline are autosaved to `localStorage`; the undo/redo stack is memory-only and does not survive a page reload. QuickEdit does not upload drafts or autosaves to a QuickEdit-operated server.
- **Uploads go directly to OpenStreetMap.** Nothing is sent as an OSM edit until you explicitly choose **Upload to OSM**. The browser then sends the changeset directly to the OSM API you selected. OSM stores accepted changesets and map edits on its own servers, as the intended destination of an OSM editor.
- **Authentication is browser-side.** QuickEdit uses OSM OAuth 2.0 Authorization Code with PKCE. The current osm-auth library stores its access token and temporary PKCE values in browser `localStorage`, not `sessionStorage`. The token is sent directly to the selected OSM API in an Authorization header. Sign out in QuickEdit to remove the stored token.
- **Third-party map providers.** Map tiles, labels and imagery are requested directly by your browser from the providers listed in [IMAGERY.md](IMAGERY.md). Those providers receive normal connection metadata such as your IP address; their privacy policies apply.

Clearing this site's browser storage removes local drafts, preferences and the stored OAuth token. Export important work before clearing site data.

QuickEdit is independent and is not operated by the OpenStreetMap Foundation. Questions: see [MAINTAINERS.md](MAINTAINERS.md).
