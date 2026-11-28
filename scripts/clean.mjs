#!/usr/bin/env node
/**
 * QuickEdit "clean everything" script.
 *
 *   npm run clean       - build outputs, caches and generated files
 *   npm run clean:dist  - only generated build outputs (fast)
 *   npm run clean:all   - everything above plus dependencies, Rust target
 *                         directory and local editor state
 */
import { readdir, rm, stat } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = new Set(process.argv.slice(2));
const all = args.has('--all');
const distOnly = args.has('--dist-only');

const buildArtifacts = [
  'dist',
  'build',
  'coverage',
  'out',
  '.turbo',
  '.vite',
  'public/wasm',
  'src/wasm/pkg',
  'editor/dist',
];

const caches = ['.eslintcache', '.cache', '*.tsbuildinfo', 'node_modules/.vite', 'node_modules/.vitest'];

const heavy = [
  'node_modules',
  'crates/quickedit-core/target',
  'target',
  '.parcel-cache',
  '.output',
  '.nuxt',
  '.svelte-kit',
];

const localState = ['test-results', 'playwright-report', '.DS_Store'];

const targets = distOnly ? buildArtifacts : [...buildArtifacts, ...caches, ...(all ? [...heavy, ...localState] : [])];

async function* expand(pattern) {
  if (!pattern.includes('*')) {
    yield pattern;
    return;
  }
  const directory = resolve(root, pattern.slice(0, pattern.lastIndexOf('/') + 1) || '.');
  const prefix = pattern.slice(pattern.lastIndexOf('/') + 1).split('*')[0];
  const suffix = pattern.split('*').at(-1);
  try {
    for (const entry of await readdir(directory)) {
      if (entry.startsWith(prefix) && entry.endsWith(suffix ?? '')) {
        yield relative(root, resolve(directory, entry));
      }
    }
  } catch {
    // A missing directory simply has no matches.
  }
}

let removed = 0;
for (const pattern of targets) {
  for await (const entry of expand(pattern)) {
    const path = resolve(root, entry);
    try {
      await stat(path);
    } catch {
      continue;
    }
    try {
      await rm(path, { recursive: true, force: true });
      console.log(`removed  ${relative(root, path) || '.'}`);
      removed++;
    } catch (error) {
      console.error(`failed   ${relative(root, path)}: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

console.log(
  removed === 0
    ? 'Nothing to clean — already tidy.'
    : `Cleaned ${removed} path${removed === 1 ? '' : 's'}.${all ? ' Dependencies removed; run npm install to restore.' : ''}`,
);
