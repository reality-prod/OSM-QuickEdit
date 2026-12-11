import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const schemaBase = 'https://raw.githubusercontent.com/openstreetmap/id-tagging-schema/main/';
const idBase = 'https://raw.githubusercontent.com/openstreetmap/iD/develop/';

const schemaFiles = [
  'dist/presets.min.json',
  'dist/fields.min.json',
  'dist/preset_categories.min.json',
  'dist/preset_defaults.min.json',
  'dist/deprecated.min.json',
  'dist/discarded.min.json',
  'dist/translations/en.min.json',
];
const iconFiles = [
  'svg/fontawesome/fas-futbol.svg',
  'svg/fontawesome/fas-running.svg',
  'svg/fontawesome/fas-swimming-pool.svg',
  'svg/fontawesome/fas-swimmer.svg',
  'svg/fontawesome/fas-table-tennis.svg',
  'svg/iD-sprite/presets/highway-residential.svg',
  'svg/iD-sprite/presets/relation.svg',
  'svg/iD-sprite/presets/other-line.svg',
];

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  return response.text();
}

const dataDirectory = resolve(root, 'src/data/id-tagging-schema');
const iconDirectory = resolve(root, 'src/assets/icons/id');
await mkdir(dataDirectory, { recursive: true });
await mkdir(iconDirectory, { recursive: true });

const schemaPackage = JSON.parse(await fetchText(`${schemaBase}package.json`));
for (const relativePath of schemaFiles) {
  const content = await fetchText(schemaBase + relativePath);
  JSON.parse(content);
  const filename = relativePath.endsWith('translations/en.min.json')
    ? 'translations.en.min.json'
    : relativePath.split('/').at(-1);
  await writeFile(resolve(dataDirectory, filename), content.endsWith('\n') ? content : content + '\n');
}

await writeFile(resolve(dataDirectory, 'LICENSE.md'), await fetchText(schemaBase + 'LICENSE.md'));
await writeFile(resolve(iconDirectory, 'LICENSE.md'), await fetchText(idBase + 'LICENSE.md'));
for (const relativePath of iconFiles) {
  const content = await fetchText(idBase + relativePath);
  if (!content.trimStart().startsWith('<svg')) throw new Error(`Unexpected SVG payload: ${relativePath}`);
  await writeFile(resolve(iconDirectory, relativePath.split('/').at(-1)), content);
}

const metadata = {
  source: 'https://github.com/openstreetmap/id-tagging-schema',
  ref: 'main',
  version: schemaPackage.version,
  license: 'ISC',
  dataFiles: schemaFiles.map((path) => path.endsWith('translations/en.min.json') ? 'translations.en.min.json' : path.split('/').at(-1)),
  iconsSource: 'https://github.com/openstreetmap/iD',
  iconsRef: 'develop',
  iconFiles,
  translationFile: 'translations.en.min.json',
  translationLocale: 'en',
  idLicenseFile: 'src/assets/icons/id/LICENSE.md',
  iconLicenses: { id: 'ISC', fontAwesome: 'CC-BY-4.0' },
};
await writeFile(resolve(dataDirectory, 'source.json'), JSON.stringify(metadata, null, 2) + '\n');
console.log(`Updated ${schemaFiles.length} schema datasets and ${iconFiles.length} iD SVG assets (schema ${schemaPackage.version}).`);
