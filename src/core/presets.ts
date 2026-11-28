import type { OsmElement, Tags } from './types';

export type FieldType = 'text' | 'combo' | 'select' | 'checkbox' | 'number';

export interface PresetField {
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
}

/** A friendly starter set, in the spirit of iD's presets. */
export const presets: Preset[] = [
  {
    id: 'highway/residential',
    label: 'Residential road',
    icon: '🛣️',
    category: 'Roads',
    geometry: ['way', 'area'],
    tags: { highway: 'residential' },
    fields: [
      { key: 'name', label: 'Name', type: 'text', placeholder: 'Maple Street' },
      { key: 'maxspeed', label: 'Max speed (km/h)', type: 'number' },
      { key: 'oneway', label: 'Oneway', type: 'select', options: ['yes', 'no'] },
      { key: 'surface', label: 'Surface', type: 'combo', options: ['asphalt', 'concrete', 'gravel', 'dirt'] },
    ],
  },
  {
    id: 'highway/footway',
    label: 'Footpath',
    icon: '🚶',
    category: 'Roads',
    geometry: ['way', 'area'],
    tags: { highway: 'footway' },
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'surface', label: 'Surface', type: 'combo', options: ['paved', 'gravel', 'dirt'] },
      { key: 'access', label: 'Access', type: 'select', options: ['yes', 'no', 'private', 'permissive'] },
    ],
  },
  {
    id: 'building',
    label: 'Building',
    icon: '🏢',
    category: 'Buildings',
    geometry: ['area'],
    tags: { building: 'yes' },
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'building:levels', label: 'Levels', type: 'number' },
      { key: 'addr:housenumber', label: 'House number', type: 'text' },
      { key: 'addr:street', label: 'Street', type: 'text' },
    ],
  },
  {
    id: 'amenity/cafe',
    label: 'Café',
    icon: '☕',
    category: 'Food & drink',
    geometry: ['node', 'area'],
    tags: { amenity: 'cafe' },
    fields: [
      { key: 'name', label: 'Name', type: 'text', placeholder: 'Leaf & Bean' },
      { key: 'cuisine', label: 'Cuisine', type: 'combo', options: ['coffee_shop', 'pastry', 'sandwich'] },
      { key: 'outdoor_seating', label: 'Outdoor seating', type: 'checkbox' },
      { key: 'addr:street', label: 'Street', type: 'text' },
    ],
  },
  {
    id: 'amenity/restaurant',
    label: 'Restaurant',
    icon: '🍽️',
    category: 'Food & drink',
    geometry: ['node', 'area'],
    tags: { amenity: 'restaurant' },
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'cuisine', label: 'Cuisine', type: 'combo', options: ['italian', 'chinese', 'indian', 'mexican', 'vegetarian'] },
      { key: 'addr:housenumber', label: 'House number', type: 'text' },
    ],
  },
  {
    id: 'amenity/bench',
    label: 'Bench',
    icon: '🪑',
    category: 'Amenities',
    geometry: ['node', 'area'],
    tags: { amenity: 'bench' },
    fields: [
      { key: 'material', label: 'Material', type: 'combo', options: ['wood', 'metal', 'stone'] },
      { key: 'backrest', label: 'Backrest', type: 'select', options: ['yes', 'no'] },
    ],
  },
  {
    id: 'amenity/drinking_water',
    label: 'Drinking water',
    icon: '🚰',
    category: 'Amenities',
    geometry: ['node'],
    tags: { amenity: 'drinking_water' },
    fields: [{ key: 'drinking_water:legal', label: 'Potable', type: 'select', options: ['yes', 'no'] }],
  },
  {
    id: 'natural/tree',
    label: 'Tree',
    icon: '🌳',
    category: 'Nature',
    geometry: ['node'],
    tags: { natural: 'tree' },
    fields: [
      { key: 'species', label: 'Species', type: 'text', placeholder: 'Quercus robur' },
      { key: 'height', label: 'Height (m)', type: 'number' },
    ],
  },
  {
    id: 'leisure/park',
    label: 'Park',
    icon: '🌲',
    category: 'Nature',
    geometry: ['area', 'relation'],
    tags: { leisure: 'park' },
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'access', label: 'Access', type: 'select', options: ['yes', 'permissive', 'private'] },
    ],
  },
  {
    id: 'shop',
    label: 'Shop',
    icon: '🏪',
    category: 'Shops',
    geometry: ['node', 'area'],
    tags: { shop: 'yes' },
    fields: [
      { key: 'shop', label: 'Shop type', type: 'combo', options: ['convenience', 'bakery', 'clothes', 'books', 'supermarket'] },
      { key: 'name', label: 'Name', type: 'text' },
    ],
  },
  {
    id: 'place/city',
    label: 'City or town',
    icon: '🏙️',
    category: 'Places',
    geometry: ['node', 'area', 'relation'],
    tags: { place: 'town' },
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'population', label: 'Population', type: 'number' },
    ],
  },
  {
    id: 'route/route',
    label: 'Route relation',
    icon: '🧭',
    category: 'Relations',
    geometry: ['relation'],
    tags: { type: 'route', route: 'road' },
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'from', label: 'From', type: 'text' },
      { key: 'to', label: 'To', type: 'text' },
    ],
  },
];

export function searchPresets(query: string): Preset[] {
  const q = query.trim().toLowerCase();
  if (!q) return presets;
  return presets.filter(
    (preset) =>
      preset.label.toLowerCase().includes(q) ||
      preset.id.includes(q) ||
      preset.category.toLowerCase().includes(q) ||
      Object.entries(preset.tags).some(([key, value]) => `${key}=${value}`.includes(q)),
  );
}

/** Best matching preset for an element (most matching tags wins). */
export function matchPreset(element: OsmElement): Preset | undefined {
  let best: Preset | undefined;
  let bestScore = 0;
  for (const preset of presets) {
    const score = Object.entries(preset.tags).filter(([key, value]) => element.tags[key] === value).length;
    if (score > bestScore) {
      best = preset;
      bestScore = score;
    }
  }
  return best;
}

export function applyPreset(tags: Tags, preset: Preset): Tags {
  const result = { ...tags };
  for (const [key, value] of Object.entries(preset.tags)) {
    // Preset keys like "shop" with value "yes" are hints, not hard requirements.
    if (value !== 'yes' || !(key in result)) result[key] = value;
  }
  return result;
}

export const categories = [...new Set(presets.map((preset) => preset.category))];
