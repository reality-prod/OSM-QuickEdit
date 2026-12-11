import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const schemaBase = 'https://raw.githubusercontent.com/openstreetmap/id-tagging-schema/main/';
const idBase = 'https://raw.githubusercontent.com/openstreetmap/iD/develop/';
const idTreeUrl = 'https://api.github.com/repos/openstreetmap/iD/git/trees/develop?recursive=1';

const schemaFiles = [
  'dist/presets.min.json',
  'dist/fields.min.json',
  'dist/preset_categories.min.json',
  'dist/preset_defaults.min.json',
  'dist/deprecated.min.json',
  'dist/discarded.min.json',
  'dist/translations/en.min.json',
];

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  return response.text();
}

function invertSvg(source) {
  if (!/<svg\\b/i.test(source)) throw new Error('Expected an SVG root element');
  return source.replace(/<svg\\b([^>]*)>/i, (_, attributes) => {
    const style = attributes.match(/\\bstyle=(["'])(.*?)\\1/i);
    if (style) {
      const updated = `${style[2].replace(/;?\\s*filter\\s*:[^;]+;?/i, '')};filter:invert(1)`;
      return `<svg${attributes.replace(style[0], `style=${style[1]}${updated}${style[1]}`)}>`;
    }
    return `<svg${attributes} style="filter:invert(1)">`;
  });
}

const dataDirectory = resolve(root, 'src/data/id-tagging-schema');
const iconRoot = resolve(root, 'src/assets/icons/id');
const lightDirectory = resolve(iconRoot, 'light');
const darkDirectory = resolve(iconRoot, 'dark');
await mkdir(dataDirectory, { recursive: true });
await rm(lightDirectory, { recursive: true, force: true });
await rm(darkDirectory, { recursive: true, force: true });
await mkdir(lightDirectory, { recursive: true });
await mkdir(darkDirectory, { recursive: true });

const schemaPackage = JSON.parse(await fetchText(`${schemaBase}package.json`));
for (const relativePath of schemaFiles) {
  const content = await fetchText(schemaBase + relativePath);
  JSON.parse(content);
  const filename = relativePath.endsWith('translations/en.min.json')
    ? 'translations.en.min.json'
    : relativePath.split('/').at(-1);
  await writeFile(resolve(dataDirectory, filename), content.endsWith('\\n') ? content : content + '\\n');
}

await writeFile(resolve(dataDirectory, 'LICENSE.md'), await fetchText(schemaBase + 'LICENSE.md'));
await writeFile(resolve(iconRoot, 'LICENSE.md'), await fetchText(idBase + 'LICENSE.md'));

const tree = JSON.parse(await fetchText(idTreeUrl));
const iconFiles = tree.tree
  .map((entry) => entry.path)
  .filter((path) => path.startsWith('svg/fontawesome/') || path.startsWith('svg/iD-sprite/'))
  .filter((path) => path.endsWith('.svg'))
  .sort();

if (iconFiles.length === 0) throw new Error('The iD SVG icon tree was empty');
for (let offset = 0; offset < iconFiles.length; offset += 16) {
  const batch = iconFiles.slice(offset, offset + 16);
  const assets = await Promise.all(batch.map(async (relativePath) => {
    const content = await fetchText(idBase + relativePath);
    if (!content.trimStart().startsWith('<svg')) throw new Error(`Unexpected SVG payload: ${relativePath}`);
    const destination = relativePath.replace(/^svg\\//, '');
    return { destination, content, dark: invertSvg(content) };
  }));
  for (const asset of assets) {
    const lightPath = resolve(lightDirectory, asset.destination);
    const darkPath = resolve(darkDirectory, asset.destination);
    await mkdir(dirname(lightPath), { recursive: true });
    await mkdir(dirname(darkPath), { recursive: true });
    await writeFile(lightPath, asset.content);
    await writeFile(darkPath, asset.dark);
  }
}

const metadata = {
  source: 'https://github.com/openstreetmap/id-tagging-schema',
  ref: 'main',
  version: schemaPackage.version,
  license: 'ISC',
  dataFiles: schemaFiles.map((path) => path.endsWith('translations/en.min.json') ? 'translations.en.min.json' : path.split('/').at(-1)),
  iconsSource: 'https://github.com/openstreetmap/iD/tree/develop/svg',
  iconsRef: 'develop',
  iconCount: iconFiles.length,
  iconFiles,
  lightDirectory: 'src/assets/icons/id/light',
  darkDirectory: 'src/assets/icons/id/dark',
  darkVariant: 'A byte-for-byte SVG copy with an invert(1) filter on the root SVG element',
  translationFile: 'translations.en.min.json',
  translationLocale: 'en',
  idLicenseFile: 'src/assets/icons/id/LICENSE.md',
  iconLicenses: { id: 'ISC', fontAwesome: 'CC-BY-4.0' },
};
await writeFile(resolve(dataDirectory, 'source.json'), JSON.stringify(metadata, null, 2) + '\\n');
console.log(`Updated ${schemaFiles.length} schema datasets and ${iconFiles.length} light/dark iD SVG pairs (schema ${schemaPackage.version}).`);
