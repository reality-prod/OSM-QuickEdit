# Vendored iD SVG icon library

QuickEdit vendors every SVG asset in the OpenStreetMap iD repository's `svg/fontawesome/` and `svg/iD-sprite/` directories at the upstream `develop` snapshot. The files are copied as SVG source assets, not redrawn.

- iD sprite artwork is covered by the ISC license. The upstream iD license is preserved in `LICENSE.md`.
- The Font Awesome artwork distributed by iD is © Fonticons, Inc. and licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
- Each source SVG has a matching file under `dark/`. Those variants are copies with an `invert(1)` SVG filter applied to the root element so dark-theme UI can use the same artwork with inverted luminance.

The canonical source paths and count are recorded in `src/data/id-tagging-schema/source.json`. Run `npm run schema:update` to refresh the iD schema and both icon sets together.
