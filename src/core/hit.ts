import type { Graph } from './graph';
import type { OsmId, OsmNode, OsmWay } from './types';

/** Screen-space hit testing for the editor overlay. Pure so it can be unit-tested. */

export interface Pt {
  x: number;
  y: number;
}

export type PointOf = (node: OsmNode) => Pt | undefined;

export interface VertexHit {
  kind: 'vertex';
  node: OsmNode;
  pt: Pt;
  distance: number;
}

export interface EdgeHit {
  kind: 'edge';
  way: OsmWay;
  /** Index to insert a new vertex at (between index-1 and index). */
  index: number;
  lat: number;
  lon: number;
  pt: Pt;
  distance: number;
}

export interface AreaHit {
  kind: 'area';
  way: OsmWay;
  distance: number;
}

export type Hit = VertexHit | EdgeHit | AreaHit;

export interface HitOptions {
  vertexRadius?: number;
  edgeRadius?: number;
  /** Width of the clickable band inside an area's outline (iD "partial fill"). */
  areaBand?: number;
  /** Which nodes can be hit at all (hidden vertices are not interactive). */
  nodeFilter?: (node: OsmNode) => boolean;
  excludeNodes?: ReadonlySet<OsmId>;
  excludeWays?: ReadonlySet<OsmId>;
  edges?: boolean;
  areas?: boolean;
}

export function segmentProjection(p: Pt, a: Pt, b: Pt): { t: number; distance: number; point: Pt } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  const point = { x: a.x + t * dx, y: a.y + t * dy };
  return { t, distance: Math.hypot(p.x - point.x, p.y - point.y), point };
}

export function pointInPolygon(p: Pt, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function ringArea(ring: Pt[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  return Math.abs(sum) / 2;
}

/**
 * Find what is under a screen point. Priority: vertex/point, then line or area
 * outline, then the inside band of an area (smallest area wins).
 */
export function hitTest(graph: Graph, pointOf: PointOf, at: Pt, options: HitOptions = {}): Hit | undefined {
  const vertexRadius = options.vertexRadius ?? 10;
  const edgeRadius = options.edgeRadius ?? 7;
  const areaBand = options.areaBand ?? 22;

  let bestVertex: VertexHit | undefined;
  for (const node of graph.ofType('node')) {
    if (options.excludeNodes?.has(node.id)) continue;
    if (options.nodeFilter && !options.nodeFilter(node)) continue;
    const pt = pointOf(node);
    if (!pt) continue;
    const distance = Math.hypot(pt.x - at.x, pt.y - at.y);
    if (distance <= vertexRadius && (!bestVertex || distance < bestVertex.distance)) bestVertex = { kind: 'vertex', node, pt, distance };
  }
  if (bestVertex) return bestVertex;

  let bestEdge: EdgeHit | undefined;
  let bestArea: { way: OsmWay; size: number; distance: number } | undefined;
  const wantEdges = options.edges !== false;
  const wantAreas = options.areas !== false;

  for (const way of graph.ofType('way')) {
    if (options.excludeWays?.has(way.id)) continue;
    const nodes = way.nodes.map((id) => graph.node(id));
    const points: Pt[] = [];
    const lookups: OsmNode[] = [];
    for (const node of nodes) {
      const pt = node && pointOf(node);
      if (node && pt) {
        points.push(pt);
        lookups.push(node);
      }
    }
    if (points.length < 2) continue;
    const closed = graph.isClosed(way) && points.length > 3;
    let wayBest = Infinity;

    for (let i = 1; i < points.length; i++) {
      const projection = segmentProjection(at, points[i - 1], points[i]);
      wayBest = Math.min(wayBest, projection.distance);
      if (!wantEdges || projection.distance > edgeRadius) continue;
      // A small bias lets lines win over the area outline they overlap.
      const score = projection.distance + (closed ? 0.75 : 0);
      if (!bestEdge || score < bestEdge.distance) {
        const a = lookups[i - 1];
        const b = lookups[i];
        bestEdge = {
          kind: 'edge',
          way,
          index: i,
          lat: a.lat + projection.t * (b.lat - a.lat),
          lon: a.lon + projection.t * (b.lon - a.lon),
          pt: projection.point,
          distance: score,
        };
      }
    }

    if (wantAreas && closed && wayBest <= areaBand && pointInPolygon(at, points)) {
      const size = ringArea(points);
      if (!bestArea || size < bestArea.size) bestArea = { way, size, distance: wayBest };
    }
  }

  if (bestEdge) return bestEdge;
  if (bestArea) return { kind: 'area', way: bestArea.way, distance: bestArea.distance };
  return undefined;
}

export interface Midpoint {
  way: OsmWay;
  /** Insert index for a new vertex created here. */
  index: number;
  lat: number;
  lon: number;
  pt: Pt;
}

/** Draggable "add a vertex here" handles at the middle of long-enough segments. */
export function midpointsOf(graph: Graph, way: OsmWay, pointOf: PointOf, minLength = 36): Midpoint[] {
  const result: Midpoint[] = [];
  for (let i = 1; i < way.nodes.length; i++) {
    const a = graph.node(way.nodes[i - 1]);
    const b = graph.node(way.nodes[i]);
    const pa = a && pointOf(a);
    const pb = b && pointOf(b);
    if (!a || !b || !pa || !pb) continue;
    if (Math.hypot(pb.x - pa.x, pb.y - pa.y) < minLength) continue;
    result.push({
      way,
      index: i,
      lat: (a.lat + b.lat) / 2,
      lon: (a.lon + b.lon) / 2,
      pt: { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 },
    });
  }
  return result;
}
