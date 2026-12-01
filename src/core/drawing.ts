import type { Graph } from './graph';
import { addArea, addNode, addWay, insertNodeInWay } from './operations';
import type { OsmId, OsmWay, Tags } from './types';

/**
 * Draft geometry for the line / area tools. A draft lives only in the UI until
 * it is committed, so cancelling, backspacing and undoing a vertex never touch
 * the graph or the undo history.
 */

export type DraftPoint =
  /** A brand-new vertex. */
  | { kind: 'new'; lat: number; lon: number }
  /** Re-use an existing node, which connects the new way to it. */
  | { kind: 'node'; id: OsmId }
  /** A vertex that lands on an existing way and becomes part of it. */
  | { kind: 'edge'; wayId: OsmId; lat: number; lon: number };

export interface Draft {
  tool: 'line' | 'area';
  points: DraftPoint[];
  /** A line that was closed back onto its first vertex. */
  closed?: boolean;
  /** Extend an existing open way instead of creating a new one. */
  continues?: { wayId: OsmId; atStart: boolean };
}

export const MIN_VERTICES = { line: 2, area: 3 } as const;

export function draftPointKey(point: DraftPoint): string {
  return point.kind === 'node' ? `node/${point.id}` : `${point.kind}/${point.lat.toFixed(7)},${point.lon.toFixed(7)}`;
}

export function isSameDraftPoint(a: DraftPoint, b: DraftPoint): boolean {
  if (a.kind === 'node' && b.kind === 'node') return a.id === b.id;
  if (a.kind === 'node' || b.kind === 'node') return false;
  return Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lon - b.lon) < 1e-9;
}

/** Number of vertices the draft will have once committed (excluding the continued endpoint). */
export function draftVertexCount(draft: Draft): number {
  return draft.points.length;
}

export function canFinish(draft: Draft): boolean {
  if (draft.continues) return draft.points.length >= 2;
  return draft.points.length >= MIN_VERTICES[draft.tool];
}

/** The open way (if exactly one) that ends at this node, so a line can be continued from it. */
export function findContinuable(graph: Graph, nodeId: OsmId): { way: OsmWay; atStart: boolean } | undefined {
  const matches: Array<{ way: OsmWay; atStart: boolean }> = [];
  for (const way of graph.parentWays(nodeId)) {
    if (graph.isClosed(way) || way.nodes.length < 2) continue;
    if (way.nodes[0] === nodeId) matches.push({ way, atStart: true });
    else if (way.nodes.at(-1) === nodeId) matches.push({ way, atStart: false });
  }
  return matches.length === 1 ? matches[0] : undefined;
}

/** True when every node/way the draft refers to still exists (e.g. after an undo). */
export function isDraftValid(graph: Graph, draft: Draft): boolean {
  for (const point of draft.points) {
    if (point.kind === 'node' && !graph.node(point.id)) return false;
    if (point.kind === 'edge' && !graph.way(point.wayId)) return false;
  }
  return !draft.continues || Boolean(graph.way(draft.continues.wayId));
}

/**
 * Write a draft into the graph. Returns the id of the created or extended way,
 * or undefined when there is not enough geometry yet.
 */
export function commitDraft(graph: Graph, draft: Draft, tags: Tags = {}): OsmId | undefined {
  if (!isDraftValid(graph, draft) || !canFinish(draft)) return undefined;

  const ids: OsmId[] = [];
  for (const point of draft.points) {
    let id: OsmId;
    if (point.kind === 'node') {
      id = point.id;
    } else {
      id = addNode(graph, point.lat, point.lon);
      if (point.kind === 'edge') insertNodeInWay(graph, point.wayId, id);
    }
    if (ids.at(-1) !== id) ids.push(id);
  }

  if (draft.continues) {
    const way = graph.way(draft.continues.wayId);
    if (!way) return undefined;
    // The first draft point is the existing endpoint we started from.
    const added = ids.slice(1);
    if (added.length === 0) return undefined;
    way.nodes = draft.continues.atStart ? [...added.reverse(), ...way.nodes] : [...way.nodes, ...added];
    return way.id;
  }

  const distinct = new Set(ids).size;
  if (distinct < MIN_VERTICES[draft.tool]) return undefined;
  if (draft.tool === 'area') return addArea(graph, ids, tags);
  const lineIds = draft.closed && ids[0] !== ids.at(-1) ? [...ids, ids[0]] : ids;
  return addWay(graph, lineIds, tags);
}
