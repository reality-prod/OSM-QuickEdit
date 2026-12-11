/**
 * Single boundary between the editor and its computation core.
 *
 * The Rust/WASM implementation is preferred when initialized. The TypeScript
 * implementations remain complete fallbacks, so importing the editor or
 * running tests without a built WASM bundle is still supported.
 */
import { Graph } from '../core/graph';
import { type Bounds, type Change, type OsmElement, type Tags } from '../core/types';
import { haversine, pointsLength, polygonArea as tsPolygonArea, pointInPolygon as tsPointInPolygon, simplifyPolylineIndices as tsSimplifyPolylineIndices } from '../core/geometry';
import {
  parseOsmXml as tsParseOsmXml,
  serializeChangesetTags as tsSerializeChangesetTags,
  serializeOsmChange as tsSerializeOsmChange,
} from '../core/xml';
import { validateGraph } from '../core/validation';

interface WasmModule {
  version(): string;
  pointInPolygon(point:string,polygon:string):boolean;
  simplifyPolylineIndices(points:string,toleranceMeters:number):string;
  haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number;
  wayLengthMeters(points: string): number;
  polygonAreaSquareMeters(points: string): number;
  diffJson(base: string, head: string): string;
  diffSummaryJson(changes: string): string;
  validateJson(graph: string, bounds: string): string;
  osmChangeXml(changes: string, changesetId: bigint): string;
  changesetXml(tags: string): string;
  parseOsmXml(xml: string): string;
  escapeXml(value: string): string;
  default(): Promise<unknown>;
}

let wasm: WasmModule | null = null;
let attempted = false;
let initializationError: string | undefined;

/** Load the generated wasm-bindgen package once. Safe to call more than once. */
export async function initCore(): Promise<'wasm' | 'typescript'> {
  if (wasm) return 'wasm';
  if (attempted) return 'typescript';
  attempted = true;
  try {
    // Resolve against the document, not the JS bundle: the WASM package lives
    // at dist/wasm while the bundled module lives at dist/assets.
    const base = globalThis.document?.baseURI ?? globalThis.location?.href ?? './';
    const url = new URL(`${import.meta.env.BASE_URL}wasm/quickedit_core.js`, base).href;
    const module = (await import(/* @vite-ignore */ url)) as WasmModule;
    await module.default();
    wasm = module;
    initializationError = undefined;
    return 'wasm';
  } catch (error) {
    initializationError = error instanceof Error ? error.message : String(error);
    return 'typescript';
  }
}

export function coreBackend(): 'wasm' | 'typescript' {
  return wasm ? 'wasm' : 'typescript';
}

export function coreVersion(): string {
  return wasm?.version() ?? 'TypeScript fallback';
}

export function coreInitializationError(): string | undefined {
  return initializationError;
}

export function vectorPointInPolygon(
  point: { lat: number; lon: number },
  ring: Array<{ lat: number; lon: number }>,
): boolean {
  if (wasm) {
    try {
      return wasm.pointInPolygon(
        JSON.stringify([point.lat, point.lon]),
        JSON.stringify(ring.map((vertex) => [vertex.lat, vertex.lon])),
      );
    } catch {
      // Fall back to the equivalent TypeScript implementation.
    }
  }
  return tsPointInPolygon(point, ring);
}

export function simplifyPolyline(
  points: Array<{ lat: number; lon: number }>,
  toleranceMeters: number,
): number[] {
  if (wasm) {
    try {
      return JSON.parse(
        wasm.simplifyPolylineIndices(
          JSON.stringify(points.map((point) => [point.lat, point.lon])),
          toleranceMeters,
        ),
      ) as number[];
    } catch {
      // Fall back to the equivalent TypeScript implementation.
    }
  }
  return tsSimplifyPolylineIndices(points, toleranceMeters);
}
export function distanceMeters(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return wasm ? wasm.haversineMeters(a.lat, a.lon, b.lat, b.lon) : haversine(a, b);
}

export function lengthMeters(points: Array<{ lat: number; lon: number }>): number {
  const pairs = points.map((point) => [point.lat, point.lon]);
  return wasm ? wasm.wayLengthMeters(JSON.stringify(pairs)) : pointsLength(points);
}

export function areaSquareMeters(points: Array<{ lat: number; lon: number }>): number {
  const pairs = points.map((point) => [point.lat, point.lon]);
  return wasm ? wasm.polygonAreaSquareMeters(JSON.stringify(pairs)) : tsPolygonArea(points);
}

/** Compute a deterministic upload diff, using Rust when available. */
export function computeChanges(base: Graph, head: Graph): Change[] {
  if (wasm) {
    try {
      return JSON.parse(wasm.diffJson(JSON.stringify(base.toArray()), JSON.stringify(head.toArray()))) as Change[];
    } catch {
      // A bridge/schema mismatch must never make editing or upload review unavailable.
    }
  }
  const changes: Change[] = [];
  for (const element of head.all()) {
    const original = base.get(element.type, element.id);
    if (!original) changes.push({ action: 'create', element });
    else if (JSON.stringify(original) !== JSON.stringify(element)) changes.push({ action: 'update', element });
  }
  for (const element of base.all()) {
    if (!head.has(element.type, element.id) && element.id >= 0) {
      changes.push({ action: 'delete', element });
    }
  }
  const order = { create: 0, update: 1, delete: 2 };
  const typeOrder = { node: 0, way: 1, relation: 2 };
  return changes.sort(
    (a, b) =>
      order[a.action] - order[b.action] ||
      (a.action === 'delete' ? -1 : 1) * (typeOrder[a.element.type] - typeOrder[b.element.type]),
  );
}

/** Validate through the active core, preserving the TS fallback contract. */
export function validateWithCore(graph: Graph, bounds?: Bounds): ReturnType<typeof validateGraph> {
  if (wasm) {
    try {
      return JSON.parse(
        wasm.validateJson(JSON.stringify(graph.toArray()), bounds ? JSON.stringify(bounds) : ''),
      ) as ReturnType<typeof validateGraph>;
    } catch {
      // Validation must remain available even if a particular WASM call fails.
    }
  }
  return validateGraph(graph, bounds);
}

/** Serialize osmChange using Rust when available, with an identical TS fallback. */
export function serializeOsmChange(changes: Change[], changesetId: number): string {
  if (wasm) {
    try {
      return wasm.osmChangeXml(JSON.stringify(changes), BigInt(changesetId));
    } catch {
      // Fall through to the complete TypeScript serializer.
    }
  }
  return tsSerializeOsmChange(changes, changesetId);
}

/** Backwards-compatible name for the original osmChange serializer bridge. */
export function changesetXml(changes: Change[], changesetId: number): string {
  return serializeOsmChange(changes, changesetId);
}

/** Serialize changeset metadata using Rust when available, with a TS fallback. */
export function serializeChangesetTags(tags: Tags): string {
  if (wasm) {
    try {
      return wasm.changesetXml(JSON.stringify(tags));
    } catch {
      // Fall through to the complete TypeScript serializer.
    }
  }
  return tsSerializeChangesetTags(tags);
}

/** Parse OSM XML using Rust when available, with a strict TS fallback. */
export function parseOsmXml(xml: string): Graph {
  if (wasm) {
    try {
      const elements = JSON.parse(wasm.parseOsmXml(xml)) as OsmElement[];
      return Graph.from(elements);
    } catch {
      // Preserve import/download functionality if a runtime-specific parse fails.
    }
  }
  return tsParseOsmXml(xml);
}

export function escapeXml(value: string): string {
  if (wasm) {
    try {
      return wasm.escapeXml(value);
    } catch {
      // Use the fallback below.
    }
  }
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
