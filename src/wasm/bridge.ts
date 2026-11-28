/**
 * Bridge to the Rust core compiled with wasm-bindgen.
 * If public/wasm has not been built, every function falls back to the TypeScript implementation.
 */
import { Graph } from '../core/graph';
import { type Change, type OsmElement } from '../core/types';
import { haversine, pointsLength, polygonArea as tsPolygonArea } from '../core/geometry';
import { parseOsmXml as tsParseOsmXml, serializeOsmChange as tsSerializeOsmChange } from '../core/xml';
import { validateGraph } from '../core/validation';

interface WasmModule {
  version(): string;
  haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number;
  wayLengthMeters(points: string): number;
  polygonAreaSquareMeters(points: string): number;
  diffJson(base: string, head: string): string;
  diffSummaryJson(changes: string): string;
  validateJson(graph: string): string;
  osmChangeXml(changes: string, changesetId: bigint): string;
  changesetXml(tags: string): string;
  parseOsmXml(xml: string): string;
  escapeXml(value: string): string;
  default(): Promise<unknown>;
}

let wasm: WasmModule | null = null;
let attempted = false;

export async function initCore(): Promise<'wasm' | 'typescript'> {
  if (wasm) return 'wasm';
  if (attempted) return wasm ? 'wasm' : 'typescript';
  attempted = true;
  try {
    // Resolve against the document, not the JS bundle: the WASM package lives
    // at dist/wasm while the bundled module lives at dist/assets.
    const base = globalThis.document?.baseURI ?? globalThis.location?.href ?? './';
    const url = new URL(`${import.meta.env.BASE_URL}wasm/quickedit_core.js`, base).href;
    const module = (await import(/* @vite-ignore */ url)) as WasmModule;
    await module.default();
    wasm = module;
    return 'wasm';
  } catch {
    return 'typescript';
  }
}

export function coreBackend(): 'wasm' | 'typescript' {
  return wasm ? 'wasm' : 'typescript';
}

export function coreVersion(): string {
  return wasm?.version() ?? 'TypeScript fallback';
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
      // Fall through to the TypeScript implementation.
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
  return changes.sort((a, b) => order[a.action] - order[b.action]);
}

export function validateWithCore(graph: Graph): ReturnType<typeof validateGraph> {
  if (wasm) {
    try {
      return JSON.parse(wasm.validateJson(JSON.stringify(graph.toArray())));
    } catch {
      // Fall through.
    }
  }
  return validateGraph(graph);
}

export function changesetXml(changes: Change[], changesetId: number): string {
  if (wasm) {
    try {
      return wasm.osmChangeXml(JSON.stringify(changes), BigInt(changesetId));
    } catch {
      // Fall through.
    }
  }
  return tsSerializeOsmChange(changes, changesetId);
}

export function parseOsmXml(xml: string): Graph {
  if (wasm) {
    try {
      const elements = JSON.parse(wasm.parseOsmXml(xml)) as OsmElement[];
      return Graph.from(elements);
    } catch {
      // Fall through.
    }
  }
  return tsParseOsmXml(xml);
}

export function escapeXml(value: string): string {
  return wasm?.escapeXml(value) ?? String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}
