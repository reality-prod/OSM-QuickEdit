# Contributing to QuickEdit

Thanks for helping build a better map editor! QuickEdit is GPL-3.0-or-later and
every contribution is welcome: code, design, documentation, translations,
testing and bug reports.

## Ground rules

- Be kind. Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- Do not introduce proprietary dependencies or telemetry. QuickEdit stays free and open.
- Respect OSM API policies: no bulk downloading, no automated edits without review,
  honest changeset comments, and correct attribution.
- Never commit credentials, OAuth client secrets or personal access tokens.

## Development setup

```bash
node >= 20, npm >= 10, Rust >= 1.80 (optional)
npm install
npm run dev
npm run typecheck
npm test
npm run test:rust     # Rust core
npm run build:wasm    # requires wasm-pack + wasm32-unknown-unknown
```

Code style: Prettier (`npm run format`) and strict TypeScript. Rust code is
formatted with `cargo fmt` and checked with `cargo clippy -- -D warnings`.

## Workflow

1. Open an issue first for anything larger than a typo; discuss the approach.
2. Fork and create a branch: `feat/…`, `fix/…`, `docs/…`, `refactor/…`.
3. Make small, focused commits with imperative messages (`Add way splitting tool`).
4. Add or update tests for behavioural changes.
5. Run `npm run verify` before opening a pull request.
6. In the PR, describe what changed, how you tested it, and screenshots for UI work.

## Where to start

Good first areas:

- `src/core/validation.ts` — new validation rules with tests.
- `src/core/presets.ts` — more iD-style presets and fields.
- `src/imagery/sources.ts` — vetted free imagery sources.
- `src/ui/panels.ts` — accessibility improvements (ARIA, keyboard navigation).
- `crates/quickedit-core/src/` — geometry, diffs, XML, validation in Rust.
- Docs in `docs/`.

See [ROADMAP.md](ROADMAP.md) for the big-picture plan and current gaps.

## Reporting bugs

Use the bug issue template and include: browser/OS, QuickEdit version, steps to
reproduce, expected vs actual behaviour, console errors, and (if relevant) an
OSM object ID. **Never paste access tokens.**

## Security issues

Please follow [SECURITY.md](SECURITY.md) — do not open a public issue for a
vulnerability.

## Licence

By contributing you agree that your contribution is licensed under GPL-3.0-or-later.
