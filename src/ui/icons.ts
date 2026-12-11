import type { Preset } from '../core/presets';
import idSoccer from '../assets/icons/id/fas-futbol.svg?raw';
import idRunning from '../assets/icons/id/fas-running.svg?raw';
import idPool from '../assets/icons/id/fas-swimming-pool.svg?raw';
import idSwimmer from '../assets/icons/id/fas-swimmer.svg?raw';
import idTableTennis from '../assets/icons/id/fas-table-tennis.svg?raw';
import idResidential from '../assets/icons/id/highway-residential.svg?raw';
import idRelation from '../assets/icons/id/relation.svg?raw';
import idOtherLine from '../assets/icons/id/other-line.svg?raw';

/** Stroke icons (24px grid) used instead of emoji so every control shares one visual language. */
const wrap = (body: string): string =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  road: wrap('<path d="M7 21 10 3M17 21 14 3M12 5v2.5M12 11v2.5M12 17v2.5"/>'),
  path: wrap('<path d="M4 20c4-1 3-6 7-7s3-6 9-9"/><path d="M4 20h.01M20 4h.01" stroke-width="3"/>'),
  building: wrap('<path d="M5 21V4.5h9V21M14 9h5v12M3 21h18M8.5 8h2M8.5 12h2M8.5 16h2M16 13h.01M16 17h.01"/>'),
  cafe: wrap('<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9ZM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v2M12 3v2"/>'),
  restaurant: wrap('<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2.2 1.2-3 3.7-3 6.5 0 2 1 3 3 3.5"/>'),
  bench: wrap('<path d="M4 11h16M5 11v5M19 11v5M6 16h12M6 7h12v4"/>'),
  water: wrap('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z"/>'),
  tree: wrap('<path d="M12 21v-6M12 15a5 5 0 0 1-3-9 4 4 0 0 1 7.5-.5A4.5 4.5 0 0 1 15 15h-3Z"/>'),
  park: wrap('<path d="M12 21v-4M12 17H6.5L10 12H7l5-9 5 9h-3l3.5 5H12Z"/>'),
  shop: wrap('<path d="M4 9 5.5 4h13L20 9M4 9v11h16V9M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9M10 20v-5h4v5"/>'),
  place: wrap('<path d="M12 21s7-5.7 7-11.5a7 7 0 0 0-14 0C5 15.3 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>'),
  route: wrap('<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6"/>'),
  football: wrap('<path d="m12 3 6.5 3.5 2 7-5.5 7h-6l-5.5-7 2-7L12 3Z"/><path d="m8 7 4 2 4-2M8 17l4-2 4 2M12 9v6M5 10l3 2M19 10l-3 2"/>'),
  basketball: wrap('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.6 5.6c4.2 4.2 8.6 8.6 12.8 12.8M18.4 5.6C14.2 9.8 9.8 14.2 5.6 18.4"/>'),
  tennis: wrap('<circle cx="12" cy="12" r="9"/><path d="M6 4c5 3 5 13 0 16M18 4c-5 3-5 13 0 16"/>'),
  baseball: wrap('<circle cx="12" cy="12" r="9"/><path d="M7 5c3 3 3 11 0 14M17 5c-3 3-3 11 0 14M6 8l2 1M6 12l2 1M6 16l2 1M16 8l2-1M16 12l2-1M16 16l2-1"/>'),
  volleyball: wrap('<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z"/><path d="M12 3c-1 5 1 8 6 10M3.5 9c5-1 8 1 10 6M8 20c0-5 3-8 8-9"/>'),
  swimming: wrap('<path d="M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 20c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/><circle cx="8" cy="6" r="2"/><path d="m10 8 4 2 3-2M13 10l-3 4"/>'),
  athletics: wrap('<circle cx="15.5" cy="4.5" r="2"/><path d="m13 8-3 4 4 2 2 5M10 12l-4 2-3 5M14 9l4 2 3-1"/>'),
  badminton: wrap('<path d="m7 5 10 10M5 7l10 10M3 9l10 10"/><path d="M16 4c3 0 5 2 5 5l-4 4-5-5 4-4Z"/>'),
  point: wrap('<circle cx="12" cy="12" r="3.5" fill="currentColor"/><circle cx="12" cy="12" r="8"/>'),
  line: wrap('<path d="m4.5 18.5 5-8 5 4 5-8"/><circle cx="4.5" cy="18.5" r="1.8" fill="currentColor"/><circle cx="19.5" cy="6.5" r="1.8" fill="currentColor"/>'),
  area: wrap('<path d="m4 9 8-5.5 8 6-3 9.5H7L4 9Z" fill="currentColor" fill-opacity=".14"/>'),
  select: wrap('<path d="m6 3.5 12 8-5.5 1.5L10 19 6 3.5Z"/>'),
  undo: wrap('<path d="M9 7 4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-2.5" transform="translate(0 -3)"/>'),
  redo: wrap('<path d="m15 7 4.5 4.5L15 16m4-4.5h-9a5 5 0 0 0 0 10h2.5" transform="translate(0 -3)"/>'),
  trash: wrap('<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10 11v6M14 11v6"/>'),
  split: wrap('<circle cx="6" cy="6.5" r="2.5"/><circle cx="6" cy="17.5" r="2.5"/><path d="M8 8 20 18M8 16 20 6"/>'),
  reverse: wrap('<path d="M7 4 3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7"/>'),
  merge: wrap('<path d="M5 4v4a5 5 0 0 0 5 5h4a5 5 0 0 1 5 5v2M19 4v4a5 5 0 0 1-5 5"/>'),
  extend: wrap('<path d="M4 18 11 9l4 3 3-4"/><path d="M19 15v6M16 18h6"/><circle cx="4" cy="18" r="1.8" fill="currentColor"/>'),
  zoomTo: wrap('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M8.5 11h5M11 8.5v5"/>'),
  copy: wrap('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  locate: wrap('<circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="8"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
  fit: wrap('<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/><rect x="9" y="9" width="6" height="6" rx="1"/>'),
  check: wrap('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  close: wrap('<path d="m6 6 12 12M18 6 6 18"/>'),
  plus: wrap('<path d="M12 5v14M5 12h14"/>'),
  minus: wrap('<path d="M5 12h14"/>'),
  layers: wrap('<path d="m12 4 9 5-9 5-9-5 9-5Zm-9 10 9 5 9-5"/>'),
  tag: wrap('<path d="M3.5 12.5v-8h8l9 9-8 8-9-9Z"/><circle cx="8" cy="9" r="1.2" fill="currentColor"/>'),
  alert: wrap('<path d="M12 4 2.8 19.5h18.4L12 4ZM12 10v4.5M12 17.5h.01"/>'),
  edits: wrap('<path d="M5 20h4L19.5 9.5a2.1 2.1 0 0 0-3-3L6 17l-1 3Z"/>'),
  grid: wrap('<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>'),
  moon: wrap('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>'),
  help: wrap('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/>'),
  search: wrap('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'),
  sidebar: wrap('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/>'),
  chevron: wrap('<path d="m8 10 4 4 4-4"/>'),
  text: wrap('<path d="M5 7h14M5 12h14M5 17h9"/>'),
  list: wrap('<path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01" stroke-width="2.4"/>'),
} as const;

export type IconName = keyof typeof icons;

const presetIcons: Record<string, IconName> = {
  'highway/residential': 'road',
  'highway/footway': 'path',
  building: 'building',
  'amenity/cafe': 'cafe',
  'amenity/restaurant': 'restaurant',
  'amenity/bench': 'bench',
  'amenity/drinking_water': 'water',
  'natural/tree': 'tree',
  'leisure/park': 'park',
  shop: 'shop',
  'place/city': 'place',
  'route/route': 'route',
  'leisure/pitch/soccer': 'football',
  'leisure/pitch/football': 'football',
  'leisure/pitch/basketball': 'basketball',
  'leisure/pitch/tennis': 'tennis',
  'leisure/pitch/baseball': 'baseball',
  'leisure/pitch/volleyball': 'volleyball',
  'leisure/swimming_pool': 'swimming',
  'leisure/track': 'athletics',
  'leisure/pitch/badminton': 'badminton',
};

const categoryIcons: Record<string, IconName> = {
  Roads: 'road',
  Buildings: 'building',
  'Food & drink': 'restaurant',
  Amenities: 'bench',
  Nature: 'tree',
  Shops: 'shop',
  Places: 'place',
  Relations: 'route',
  Sports: 'football',
};

const schemaIconAssets: Record<string, string> = {
  'maki-soccer': idSoccer, 'fas-futbol': idSoccer,
  'fas-running': idRunning, 'maki-running': idRunning,
  'maki-swimming': idPool, 'maki-swimming-pool': idPool,
  'fas-swimming-pool': idPool, 'fas-swimmer': idSwimmer,
  'maki-table-tennis': idTableTennis, 'fas-table-tennis': idTableTennis,
  'iD-highway-residential': idResidential, 'iD-relation': idRelation, 'iD-other-line': idOtherLine,
};

export function presetIcon(preset: Preset): string {
  return schemaIconAssets[preset.icon] ?? icons[presetIcons[preset.id] ?? categoryIcons[preset.category] ?? 'point'];
}

export function geometryIcon(type: 'node' | 'way' | 'area' | 'relation'): string {
  return icons[type === 'node' ? 'point' : type === 'way' ? 'line' : type === 'area' ? 'area' : 'route'];
}
