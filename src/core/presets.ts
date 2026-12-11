import type { OsmElement, Tags } from './types';
import rawPresets from '../data/id-tagging-schema/presets.min.json';
import rawFields from '../data/id-tagging-schema/fields.min.json';
import rawCategories from '../data/id-tagging-schema/preset_categories.min.json';
import rawDefaults from '../data/id-tagging-schema/preset_defaults.min.json';
import rawDeprecated from '../data/id-tagging-schema/deprecated.min.json';
import rawDiscarded from '../data/id-tagging-schema/discarded.min.json';
import rawTranslations from '../data/id-tagging-schema/translations.en.min.json';

export type FieldType = 'text' | 'combo' | 'select' | 'checkbox' | 'number';
export interface PresetField {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  options?: string[];
  optionLabels?: Record<string, string>;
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
  searchable: boolean;
}
interface SchemaPreset {
  icon?: string;
  geometry?: string[];
  tags?: Tags;
  fields?: string[];
  moreFields?: string[];
  searchable?: boolean;
  matchScore?: number;
}
interface SchemaField {
  key?: string;
  keys?: string[];
  type?: string;
  options?: unknown[];
  reference?: { key?: string };
  placeholder?: string;
  default?: string;
}
interface SchemaCategory { members?: string[]; }
interface FieldTranslation {
  label?: string;
  placeholder?: string;
  options?: Record<string, unknown>;
  terms?: string[];
}
interface PresetTranslation { name?: string; terms?: string[]; aliases?: string[]; }
interface SchemaTranslations {
  presets: {
    categories: Record<string, { name?: string }>;
    fields: Record<string, FieldTranslation>;
    presets: Record<string, PresetTranslation>;
  };
}

const schemaPresets = rawPresets as Record<string, SchemaPreset>;
const schemaFields = rawFields as Record<string, SchemaField>;
const schemaCategories = rawCategories as Record<string, SchemaCategory>;
const translations = (rawTranslations as { en: SchemaTranslations }).en.presets;

export const presetDefaults = rawDefaults as Record<string, string[]>;
export const deprecatedTagMappings = rawDeprecated as unknown as Array<{ old: Tags; replace?: Tags }>;
export const discardedTags = rawDiscarded as Record<string, boolean>;

const categoryByPreset = new Map<string, string>();
for (const [categoryId, category] of Object.entries(schemaCategories)) {
  const label = translations.categories[categoryId]?.name ?? humanize(categoryId.replace(/^category-/, ''));
  for (const presetId of category.members ?? []) categoryByPreset.set(presetId, label);
}

function humanize(value: string): string {
  return value.split(/[\\/_-]+/).filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');
}

function expandFieldReferences(references: string[], visited = new Set<string>()): string[] {
  return references.flatMap((reference) => {
    const fieldId = reference.replace(/^\\{/, '').replace(/\\}$/, '');
    if (fieldId.startsWith('@templates/')) {
      if (visited.has(fieldId)) return [];
      visited.add(fieldId);
      return expandFieldReferences(schemaPresets[fieldId]?.fields ?? [], visited);
    }
    return schemaFields[fieldId] ? [fieldId] : [];
  });
}

function normalizeField(id: string): PresetField | undefined {
  const field = schemaFields[id];
  if (!field) return undefined;
  if (field.type === 'address') return undefined;
  const key = field.key ?? field.reference?.key ?? (field.keys?.length === 1 ? field.keys[0] : undefined);
  if (!key || key.includes('*')) return undefined;

  const translated = translations.fields[id] ?? {};
  const schemaOptions = (field.options ?? []).filter((option): option is string => typeof option === 'string');
  const options = schemaOptions.length ? schemaOptions : Object.keys(translated.options ?? {});
  const optionLabels = Object.fromEntries(options.map((option) => {
    const value = translated.options?.[option];
    const label = typeof value === 'string' ? value :
      value && typeof value === 'object' && 'title' in value && typeof value.title === 'string'
        ? value.title : option;
    return [option, label];
  }));

  const schemaType = field.type ?? 'text';
  const type: FieldType =
    ['check', 'defaultCheck', 'onewayCheck'].includes(schemaType) ? 'checkbox' :
    schemaType === 'number' || schemaType === 'integer' ? 'number' :
    ['radio', 'structureRadio', 'access'].includes(schemaType) ? 'select' :
    ['combo', 'semiCombo', 'manyCombo', 'multiCombo', 'typeCombo', 'networkCombo', 'directionalCombo'].includes(schemaType) ? 'combo' :
    'text';

  return {
    id, key, label: translated.label ?? humanize(id.split('/').at(-1) ?? id), type,
    ...((translated.placeholder ?? field.placeholder) ? { placeholder: translated.placeholder ?? field.placeholder } : {}),
    ...(options.length ? { options, optionLabels } : {}),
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
  const translated = translations.presets[id];
  if (!translated?.name || !source.tags || id.startsWith('@') || id.startsWith('category-')) return undefined;
  const geometry = normalizeGeometry(source.geometry);
  if (!geometry.length) return undefined;

  const fields = [...new Set(expandFieldReferences(source.fields ?? []))]
    .map(normalizeField).filter((field): field is PresetField => Boolean(field));
  const moreFields = [...new Set(expandFieldReferences(source.moreFields ?? []))]
    .map(normalizeField).filter((field): field is PresetField => Boolean(field));

  return {
    id, label: translated.name, icon: source.icon ?? '',
    category: categoryByPreset.get(id) ?? humanize(id.split('/')[0] ?? 'Other'),
    geometry, tags: source.tags, fields, moreFields,
    terms: [...(translated.terms ?? []), ...(translated.aliases ?? [])],
    matchScore: source.matchScore ?? 0,
    searchable: source.searchable !== false,
  };
}

/** Vendored iD Tagging Schema, normalized once into the editor's stable view model. */
export const presets: Preset[] = Object.entries(schemaPresets)
  .map(([id, definition]) => normalizePreset(id, definition))
  .filter((preset): preset is Preset => Boolean(preset))
  .sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label));

const presetsByTag = new Map<string, Preset[]>();
const wildcardPresetsByKey = new Map<string, Preset[]>();
for (const preset of presets) {
  for (const [key, value] of Object.entries(preset.tags)) {
    const index = value === '*' ? wildcardPresetsByKey : presetsByTag;
    const signature = value === '*' ? key : `${key}=${value}`;
    const bucket = index.get(signature) ?? [];
    bucket.push(preset);
    index.set(signature, bucket);
  }
}

export function searchPresets(query: string): Preset[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return presets;
  return presets.filter((preset) => preset.searchable && (
    preset.label.toLocaleLowerCase().includes(q) ||
    preset.id.toLocaleLowerCase().includes(q) ||
    preset.category.toLocaleLowerCase().includes(q) ||
    preset.terms.some((term) => term.toLocaleLowerCase().includes(q)) ||
    Object.entries(preset.tags).some(([key, value]) => `${key}=${value}`.toLocaleLowerCase().includes(q)),
  ));
}

/** Indexed exact-tag matching; the most specific candidate wins. */
export function matchPreset(element: OsmElement): Preset | undefined {
  const candidates = new Set<Preset>();
  for (const [key, value] of Object.entries(element.tags)) {
    for (const preset of presetsByTag.get(`${key}=${value}`) ?? []) candidates.add(preset);
    for (const preset of wildcardPresetsByKey.get(key) ?? []) candidates.add(preset);
  }

  let best: Preset | undefined;
  let bestScore = 0;
  for (const preset of candidates) {
    const entries = Object.entries(preset.tags);
    const exactEntries = entries.filter(([, value]) => value !== '*');
    const wildcardEntries = entries.filter(([, value]) => value === '*');
    if (!entries.length ||
      !exactEntries.every(([key, value]) => element.tags[key] === value) ||
      !wildcardEntries.every(([key]) => key in element.tags)) continue;
    // Exact schema tags carry more weight than a wildcard fallback.
    const score = exactEntries.length * 2 + wildcardEntries.length;
    if (score > bestScore || (score === bestScore && preset.matchScore > (best?.matchScore ?? 0))) {
      best = preset;
      bestScore = score;
    }
  }
  return best;
}

export function applyPreset(tags: Tags, preset: Preset): Tags {
  const result = { ...tags };
  for (const [key, value] of Object.entries(preset.tags)) {
    if (value === '*') continue;
    if (value !== 'yes' || !(key in result)) result[key] = value;
  }
  return result;
}

export const categories = [...new Set(presets.map((preset) => preset.category))].sort((a, b) => a.localeCompare(b));
