# Security Policy

## Supported versions

QuickEdit is experimental. Security fixes are applied to the latest `main`
branch and to the most recent tagged pre-release.

| Version | Supported |
| ------- | --------- |
| main    | ✅        |
| < 0.1   | ❌        |

## Reporting a vulnerability

**Please do not open a public GitHub issue for security problems.**

Use one of these private channels:

1. GitHub → *Security* → *Report a vulnerability* (private advisory), or
2. Email the maintainers listed in [MAINTAINERS.md](MAINTAINERS.md).

Include:

- affected version / commit,
- steps to reproduce or proof of concept,
- impact (e.g. token leakage, XSS, unintended edits),
- suggested fix if you have one.

You should receive an acknowledgement within 7 days. We will keep you informed
while investigating and will credit you in the advisory unless you prefer to
remain anonymous. Please give us a reasonable time to fix before disclosure.

## Security model

- OAuth 2.0 PKCE runs entirely in the browser: no client secret is shipped.
- Access tokens are stored in `sessionStorage` by default (optional local storage
  is clearly labelled), and are never sent to QuickEdit-operated servers.
- All OSM requests use HTTPS and the browser's standard CORS mechanism.
- Editor content is treated as untrusted data: OSM XML is parsed with
  `DOMParser` and escaped on output; no `innerHTML` from remote data.
- No third-party analytics, trackers or remote code are loaded by the app.

## Known limitations (experimental)

- Changeset upload and conflict resolution are still in progress: always
  review changes in the changes panel before uploading.
- The OAuth redirect URI must be HTTPS (or `localhost`) as required by OSM.
- Imagery providers' terms are outside our control; see [IMAGERY.md](IMAGERY.md).
