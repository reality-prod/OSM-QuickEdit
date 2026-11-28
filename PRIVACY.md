# Privacy

QuickEdit is designed to be private by default.

- **No accounts.** You sign in with your OpenStreetMap account via OAuth 2.0 PKCE.
- **No telemetry.** There is no analytics, tracking, advertising or error-reporting
  service. QuickEdit does not operate a backend that collects your edits.
- **Local data.** Map data you download, your in-progress edits, history and
  preferences live in your browser's memory and `localStorage` on your device.
  `npm run clean` does not touch browser data; use your browser settings to clear it.
- **Tokens.** Access tokens are kept in `sessionStorage` (cleared when the tab
  closes) unless you explicitly enable "remember me". Tokens are only sent to
  `openstreetmap.org` (or the API endpoint you selected).
- **Third parties.** Map tiles and imagery are requested directly from the
  providers listed in [IMAGERY.md](IMAGERY.md); those requests reveal your IP
  address to them, as with any web map. Provider privacy policies apply.

Questions: open a (non-security) discussion, or use the contacts in
[MAINTAINERS.md](MAINTAINERS.md).
