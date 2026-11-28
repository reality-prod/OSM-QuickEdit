import type { Graph } from '../core/graph';
import type { OsmElement } from '../core/types';

export interface Point {
  x: number;
  y: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export type LabelClass = 'place-major' | 'place-minor' | 'poi' | 'area' | 'road';

export interface MapLabel {
  id: string;
  text: string;
  cls: LabelClass;
  size: number;
  /** Anchor point for point labels. */
  x: number;
  y: number;
  /** Path (left-to-right) for labels that follow a road. */
  path?: string;
  rank: number;
  width: number;
  height: number;
}

const MAJOR_PLACES = new Set(['country', 'state', 'region', 'province', 'city', 'town']);
const MINOR_PLACES = new Set(['village', 'suburb', 'hamlet', 'neighbourhood', 'quarter', 'borough', 'locality', 'isolated_dwelling']);
const NAMED_ROADS = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
  'living_street', 'pedestrian', 'service', 'road', 'footway', 'path', 'cycleway', 'track',
]);
const AREA_KEYS = ['building', 'leisure', 'landuse', 'natural', 'amenity', 'shop', 'tourism', 'waterway'];
const MAX_LABELS = 450;

const sizeFor = (cls: LabelClass, place?: string): number => {
  if (cls === 'place-major') return place === 'city' || place === 'country' || place === 'state' ? 18 : 16;
  if (cls === 'place-minor') return 13;
  if (cls === 'poi') return 11;
  if (cls === 'area') return 11;
  return 11;
};

/** Rough text width without touching the DOM (works in tests and keeps rendering fast). */
export function estimateWidth(text: string, size: number): number {
  return text.length * size * 0.58 + 8;
}

/** Minimum zoom at which a label class is shown. */
export function minZoomFor(cls: LabelClass): number {
  switch (cls) {
    case 'place-major':
      return 10;
    case 'place-minor':
      return 14;
    case 'road':
      return 16;
    case 'area':
      return 17;
    case 'poi':
      return 17;
  }
}

function pathLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return total;
}

function intersects(a: MapLabel, b: MapLabel): boolean {
  const ax = a.x - a.width / 2;
  const ay = a.y - a.height / 2;
  const bx = b.x - b.width / 2;
  const by = b.y - b.height / 2;
  return ax < bx + b.width && ax + a.width > bx && ay < by + b.height && ay + a.height > by;
}

function nameOf(element: OsmElement): string | undefined {
  const name = element.tags.name?.trim();
  return name ? name : undefined;
}

function areaCentroid(points: Point[]): Point {
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

/**
 * Build the visible name labels for the current view: place names, POI names,
 * area names and street names that follow the road. Labels are ranked
 * (places first) and greedily de-overlapped so the map stays readable.
 */
export function buildLabels(
  graph: Graph,
  project: (lat: number, lon: number) => Point,
  zoom: number,
  viewport: Viewport,
): MapLabel[] {
  const candidates: MapLabel[] = [];
  const onScreen = (p: Point, margin = 40): boolean =>
    p.x > -margin && p.y > -margin && p.x < viewport.width + margin && p.y < viewport.height + margin;

  for (const node of graph.ofType('node')) {
    const text = nameOf(node);
    if (!text) continue;
    const place = node.tags.place;
    let cls: LabelClass | undefined;
    if (place && MAJOR_PLACES.has(place)) cls = 'place-major';
    else if (place && MINOR_PLACES.has(place)) cls = 'place-minor';
    else if (Object.keys(node.tags).some((key) => AREA_KEYS.includes(key) || key === 'office' || key === 'historic')) cls = 'poi';
    if (!cls || zoom < minZoomFor(cls)) continue;
    const point = project(node.lat, node.lon);
    if (!onScreen(point)) continue;
    const size = sizeFor(cls, place);
    const isPlace = cls.startsWith('place');
    candidates.push({
      id: `node/${node.id}`,
      text,
      cls,
      size,
      // POI names sit beside their dot; place names are centred on the point.
      x: isPlace ? point.x : point.x + 8 + estimateWidth(text, size) / 2,
      y: isPlace ? point.y : point.y,
      rank: cls === 'place-major' ? 0 : cls === 'place-minor' ? 1 : 3,
      width: estimateWidth(text, size),
      height: size + 6,
    });
  }

  for (const way of graph.ofType('way')) {
    const text = nameOf(way);
    if (!text) continue;
    const highway = way.tags.highway;
    const isRoad = Boolean(highway && NAMED_ROADS.has(highway));
    const isArea = !isRoad && graph.isClosed(way) && AREA_KEYS.some((key) => key in way.tags);
    if (!isRoad && !isArea) continue;
    const cls: LabelClass = isRoad ? 'road' : 'area';
    if (zoom < minZoomFor(cls)) continue;
    const nodes = graph.wayNodes(way);
    if (nodes.length < 2) continue;
    const points = nodes.map((node) => project(node.lat, node.lon));
    if (!points.some((point) => onScreen(point, 0))) continue;
    const size = sizeFor(cls);
    const width = estimateWidth(text, size);

    if (isArea) {
      const center = areaCentroid(points);
      if (!onScreen(center, 0)) continue;
      candidates.push({ id: `way/${way.id}`, text, cls, size, x: center.x, y: center.y, rank: 2, width, height: size + 6 });
      continue;
    }

    // Roads: only label if the visible stretch is long enough to hold the text.
    if (pathLength(points) < width * 0.9) continue;
    const ordered = points[points.length - 1].x < points[0].x ? [...points].reverse() : points;
    const mid = ordered[Math.floor(ordered.length / 2)];
    candidates.push({
      id: `way/${way.id}`,
      text,
      cls,
      size,
      x: mid.x,
      y: mid.y,
      path: ordered.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' '),
      rank: 4,
      width,
      height: size + 6,
    });
  }

  candidates.sort((a, b) => a.rank - b.rank || b.width - a.width);
  const placed: MapLabel[] = [];
  for (const label of candidates) {
    if (placed.length >= MAX_LABELS) break;
    // Path labels are tested by their midpoint box; good enough to avoid pile-ups.
    if (placed.some((other) => intersects(label, other))) continue;
    placed.push(label);
  }
  return placed;
}
