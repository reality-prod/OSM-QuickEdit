import type { OsmElement, Tags } from './types';
import rawPresets from '../data/id-tagging-schema/presets.min.json';
import rawFields from '../data/id-tagging-schema/fields.min.json';
import rawCategories from '../data/id-tagging-schema/preset_categories.min.json';

export type FieldType = 'text' | 'combo' | 'select' | 'checkbox' | 'number';
export interface PresetField {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  options?: string[];
  default?: string;
}
export interface Preset {
  id: string;
  label: string;
  icon: string;
  category: string;
  geometry: Array<'node' | 'way' | 'relation' | 'area'>;
  tags: Tags;
  fields: PresetField[];
  moreFields: PresetField[];
  terms: string[];
  matchScore: number;
}
interface SchemaPreset {
  name?: string; icon?: string; geometry?: string[]; tags?: Tags;
  fields?: string[]; terms?: string[]; searchable?: boolean; matchScore?: number;
}
interface SchemaField {
  key?: string; keys?: string[]; label?: string; type?: string;
  options?: unknown[]; placeholder?: string; default?: string;
}
interface SchemaCategory { members?: string[]; }

const schemaPresets = rawPresets as Record<string, SchemaPreset>;
const schemaFields = rawFields as Record<string, SchemaField>;
const schemaCategories = rawCategories as Record<string, SchemaCategory>;
const categoryByPreset = new Map<string, string>();

for (const [categoryId, category] of Object.entries(schemaCategories)) {
  const label = humanize(categoryId.replace(/^category-/, ''));
  for (const presetId of category.members ?? []) categoryByPreset.set(presetId, label);
}

function humanize(value: string): string {
  return value.split(/[\\/_-]+/).filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');
}

function fieldReferences(id: string, visited = new Set<string>()): string[] {
  if (visited.has(id)) return [];
  visited.add(id);
  const definition = schemaPresets[id];
  if (!definition) return [];
  return (definition.fields ?? []).flatMap((reference) => {
    const fieldId = reference.replace(/^\\{/, '').replace(/\\}$/, '');
    if (fieldId.startsWith('@templates/')) return fieldReferences(fieldId, visited);
    return schemaFields[fieldId] ? [fieldId] : [];
  });
}

function normalizeField(id: string): PresetField | undefined {
  const field = schemaFields[id];
  if (!field) return undefined;
  const key = field.key ?? field.keys?.[0];
  if (!key) return undefined;
  const options = (field.options ?? []).filter((option): option is string => typeof option === 'string');
  const schemaType = field.type ?? 'text';
  const type: FieldType =
    schemaType === 'check' ? 'checkbox' :
    schemaType === 'number' ? 'number' :
    schemaType === 'radio' || schemaType === 'access' ? 'select' :
    schemaType === 'combo' || schemaType === 'semiCombo' || schemaType === 'manyCombo' ? 'combo' :
    'text';
  return {
    id, key, label: field.label ?? humanize(id.split('/').at(-1) ?? id), type,
    ...(field.placeholder ? { placeholder: field.placeholder } : {}),
    ...(options.length ? { options } : {}),
    ...(field.default ? { default: field.default } : {}),
  };
}

function normalizeGeometry(geometry: string[] = []): Preset['geometry'] {
  const result = new Set<Preset['geometry'][number]>();
  for (const item of geometry) {
    if (item === 'point' || item === 'vertex') result.add('node');
    else if (item === 'line') result.add('way');
    else if (item === 'area') result.add('area');
    else if (item === 'relation') result.add('relation');
  }
  return [...result];
}

function normalizePreset(id: string, source: SchemaPreset): Preset | undefined {
  if (!source.name || !source.tags || source.searchable === false || id.startsWith('@') || id.startsWith('category-')) return undefined;
  const geometry = normalizeGeometry(source.geometry);
  if (!geometry.length) return undefined;
  const fields = [...new Set(fieldReferences(id))]
    .map(normalizeField).filter((field): field is PresetField => Boolean(field));
  return {
    id, label: source.name, icon: source.icon ?? '',
    category: categoryByPreset.get(id) ?? humanize(id.split('/')[0] ?? 'Other'),
    geometry, tags: source.tags, fields, terms: source.terms ?? [], matchScore: source.matchScore ?? 0,
  };
}

/** Vendored iD Tagging Schema, normalized once into the editor's stable view model. */
export const presets: Preset[] = Object.entries(schemaPresets)
  .map(([id, definition]) => normalizePreset(id, definition))
  .filter((preset): preset is Preset => Boolean(preset))
  .sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label));

export function searchPresets(query: string): Preset[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return presets;
  return presets.filter((preset) =>
    preset.label.toLocaleLowerCase().includes(q) ||
    preset.id.toLocaleLowerCase().includes(q) ||
    preset.category.toLocaleLowerCase().includes(q) ||
    preset.terms.some((term) => term.toLocaleLowerCase().includes(q)) ||
    Object.entries(preset.tags).some(([key, value]) => `${key}=${value}`.toLocaleLowerCase().includes(q)),
  );
}

/** Exact tag matches first; matchScore resolves schema-defined ties. */
export function matchPreset(element: OsmElement): Preset | undefined {
  let best: Preset | undefined;
  let bestScore = 0;
  for (const preset of presets) {
    const entries = Object.entries(preset.tags).filter(([, value]) => value !== '*');
    if (!entries.length) continue;
    const score = entries.reduce((sum, [key, value]) => sum + (element.tags[key] === value ? 1 : 0), 0);
    if (score === entries.length && (score > bestScore || (score === bestScore && preset.matchScore > (best?.matchScore ?? 0)))) {
      best = preset;
      bestScore = score;
    }
  }
  return best;
}

export function applyPreset(tags: Tags, preset: Preset): Tags {
  const result = { ...tags };
  for (const [key, value] of Object.entries(preset.tags)) {
    if (value !== 'yes' || !(key in result)) result[key] = value;
  }
  return result;
}

export const categories = [...new Set(presets.map((preset) => preset.category))].sort((a, b) => a.localeCompare(b));
