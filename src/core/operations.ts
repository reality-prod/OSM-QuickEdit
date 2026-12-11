import { Graph } from './graph';
import {
  type ElementRef,
  type OsmElement,
  type OsmId,
  type RelationMember,
  type Tags,
  createNode,
  createRelation,
  createWay,
  elementKey,
} from './types';

/** Editing operations. They mutate the supplied Graph; wrap them in EditorState.perform(). */

export function addNode(graph: Graph, lat: number, lon: number, tags: Tags = {}): OsmId {
  const node = createNode(graph.nextId('node'), lat, lon, tags);
  graph.set(node);
  return node.id;
}

export function moveNode(graph: Graph, id: OsmId, lat: number, lon: number): boolean {
  const node = graph.node(id);
  if (!node) return false;
  node.lat = lat;
  node.lon = lon;
  return true;
}

export function addWay(graph: Graph, nodes: OsmId[], tags: Tags = {}): OsmId {
  const way = createWay(graph.nextId('way'), nodes, tags);
  graph.set(way);
  return way.id;
}

export function addArea(graph: Graph, nodes: OsmId[], tags: Tags = {}): OsmId {
  const ring = [...nodes];
  if (ring.length > 1 && ring[0] !== ring[ring.length - 1]) ring.push(ring[0]);
  return addWay(graph, ring, tags);
}

export function setTag(graph: Graph, ref: ElementRef, key: string, value: string): boolean {
  const element = graph.get(ref.type, ref.id);
  if (!element) return false;
  const cleanKey = key.trim();
  if (!cleanKey) return false;
  const cleanValue = value.trim();
  if (!cleanValue) delete element.tags[cleanKey];
  else element.tags[cleanKey] = cleanValue;
  return true;
}

export function setTags(graph: Graph, ref: ElementRef, tags: Tags): boolean {
  const element = graph.get(ref.type, ref.id);
  if (!element) return false;
  element.tags = Object.fromEntries(
    Object.entries(tags)
      .map(([key, value]) => [key.trim(), String(value).trim()])
      .filter(([key, value]) => key && value),
  );
  return true;
}

/**
 * Delete an element and clean up references, like iD/JOSM:
 * orphan nodes disappear, empty relations disappear, ways keep valid node lists.
 */
export function deleteElement(graph: Graph, ref: ElementRef): OsmElement[] {
  const removed: OsmElement[] = [];
  const element = graph.get(ref.type, ref.id);
  if (!element) return removed;

  if (ref.type === 'node') {
    for (const way of graph.parentWays(ref.id)) {
      way.nodes = way.nodes.filter((id) => id !== ref.id);
      if (way.nodes.length < 2) {
        removed.push(...deleteElement(graph, { type: 'way', id: way.id }));
      }
    }
  }

  if (ref.type === 'way' || ref.type === 'relation') {
    for (const relation of graph.parentRelations(ref)) {
      relation.members = relation.members.filter((m) => !(m.type === ref.type && m.ref === ref.id));
      if (relation.members.length === 0) {
        removed.push(...deleteElement(graph, { type: 'relation', id: relation.id }));
      }
    }
  }

  if (ref.type === 'node') {
    for (const relation of graph.ofType('relation')) {
      const before = relation.members.length;
      relation.members = relation.members.filter((m) => !(m.type === 'node' && m.ref === ref.id));
      if (relation.members.length === 0 && before > 0) {
        removed.push(...deleteElement(graph, { type: 'relation', id: relation.id }));
      }
    }
  }

  graph.delete(ref.type, ref.id);
  removed.push(element);
  return removed;
}

export function addRelation(graph: Graph, members: RelationMember[] = [], tags: Tags = {}): OsmId {
  const relation = createRelation(graph.nextId('relation'), members, tags);
  graph.set(relation);
  return relation.id;
}

export function addRelationMember(graph: Graph, relationId: OsmId, member: RelationMember): boolean {
  const relation = graph.relation(relationId);
  if (!relation || !graph.has(member.type, member.ref)) return false;
  relation.members.push({ ...member });
  return true;
}

export function removeRelationMember(graph: Graph, relationId: OsmId, index: number): boolean {
  const relation = graph.relation(relationId);
  if (!relation || index < 0 || index >= relation.members.length) return false;
  relation.members.splice(index, 1);
  return true;
}

/** Split a way at a node that lies on it (JOSM-style), preserving tags. */
export function splitWay(graph: Graph, wayId: OsmId, atNodeId: OsmId): [OsmId, OsmId] | undefined {
  const way = graph.way(wayId);
  if (!way || !graph.node(atNodeId)) return undefined;
  const index = way.nodes.indexOf(atNodeId);
  if (index <= 0 || index >= way.nodes.length - 1) return undefined;

  const firstNodes = way.nodes.slice(0, index + 1);
  const secondNodes = way.nodes.slice(index);
  const tags = { ...way.tags };
  const version = way.version;
  const changeset = way.changeset;
  graph.delete('way', wayId);
  const first = createWay(graph.nextId('way'), firstNodes, tags);
  const second = createWay(graph.nextId('way'), secondNodes, tags);
  first.version = second.version = version;
  first.changeset = second.changeset = changeset;
  graph.set(first).set(second);
  return [first.id, second.id];
}

/** Connect two ways that share an end node into one (JOSM-style). */
export function mergeWays(graph: Graph, firstId: OsmId, secondId: OsmId): OsmId | undefined {
  const first = graph.way(firstId);
  const second = graph.way(secondId);
  if (!first || !second || firstId === secondId) return undefined;
  let nodes: OsmId[] = [];
  if (first.nodes.at(-1) === second.nodes[0]) nodes = [...first.nodes, ...second.nodes.slice(1)];
  else if (first.nodes.at(-1) === second.nodes.at(-1)) nodes = [...first.nodes, ...second.nodes.slice(0, -1).reverse()];
  else if (first.nodes[0] === second.nodes[0]) nodes = [...second.nodes.slice(0, -1).reverse(), ...first.nodes];
  else if (first.nodes[0] === second.nodes.at(-1)) nodes = [...second.nodes, ...first.nodes.slice(1)];
  else return undefined;

  graph.delete('way', firstId);
  graph.delete('way', secondId);
  const merged = createWay(graph.nextId('way'), nodes, { ...first.tags, ...second.tags });
  graph.set(merged);
  return merged.id;
}

/** Duplicate an element slightly offset (useful for buildings). */
export function duplicateElement(
  graph: Graph,
  ref: ElementRef,
  offsetLat = 0,
  offsetLon = 0,
): OsmId | undefined {
  const element = graph.get(ref.type, ref.id);
  if (!element) return undefined;
  if (element.type === 'node') {
    return addNode(graph, element.lat + offsetLat, element.lon + offsetLon, element.tags);
  }
  if (element.type === 'way') {
    const ids = element.nodes.map((id) => {
      const source = graph.node(id);
      return source ? addNode(graph, source.lat + offsetLat, source.lon + offsetLon) : id;
    });
    return addWay(graph, ids, element.tags);
  }
  return addRelation(
    graph,
    element.members.map((m) => ({ ...m })),
    element.tags,
  );
}

/** Square a four-corner way while preserving its orientation, winding and identity. */
export function squareWay(graph: Graph, wayId: OsmId): boolean {
  const way = graph.way(wayId);
  if (!way) return false;
  const closed = graph.isClosed(way);
  const ids = closed ? way.nodes.slice(0, -1) : way.nodes;
  if (ids.length !== 4 || new Set(ids).size !== 4) return false;
  const nodes = ids.map((id) => graph.node(id));
  if (nodes.some((node) => !node)) return false;
  const validNodes = nodes as NonNullable<(typeof nodes)[number]>[];
  const latitude = validNodes.reduce((sum, node) => sum + node.lat, 0) / validNodes.length;
  const scaleX = Math.max(0.01, Math.cos((latitude * Math.PI) / 180));
  const centerX = validNodes.reduce((sum, node) => sum + node.lon * scaleX, 0) / 4;
  const centerY = latitude;
  const points = validNodes.map((node) => ({ x: node.lon * scaleX - centerX, y: node.lat - centerY }));
  const xx = points.reduce((sum, point) => sum + point.x * point.x, 0);
  const yy = points.reduce((sum, point) => sum + point.y * point.y, 0);
  const xy = points.reduce((sum, point) => sum + point.x * point.y, 0);
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const rotated = points.map((point) => ({
    x: point.x * cosine + point.y * sine,
    y: -point.x * sine + point.y * cosine,
  }));
  const minX = Math.min(...rotated.map((point) => point.x));
  const maxX = Math.max(...rotated.map((point) => point.x));
  const minY = Math.min(...rotated.map((point) => point.y));
  const maxY = Math.max(...rotated.map((point) => point.y));
  if (maxX - minX < 1e-9 || maxY - minY < 1e-9) return false;
  const corners = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
  let best: { start: number; direction: number; score: number } | undefined;
  for (let start = 0; start < 4; start++) {
    for (const direction of [1, -1]) {
      const score = rotated.reduce((sum, point, index) => {
        const corner = corners[(start + direction * index + 8) % 4];
        return sum + (point.x - corner.x) ** 2 + (point.y - corner.y) ** 2;
      }, 0);
      if (!best || score < best.score) best = { start, direction, score };
    }
  }
  if (!best) return false;
  validNodes.forEach((node, index) => {
    const corner = corners[(best!.start + best!.direction * index + 8) % 4];
    const x = corner.x * cosine - corner.y * sine + centerX;
    const y = corner.x * sine + corner.y * cosine + centerY;
    node.lon = x / scaleX;
    node.lat = y;
  });
  return true;
}

export function isReferenced(graph: Graph, ref: ElementRef): boolean {
  return graph.parentWays(ref.id).length > 0 || graph.parentRelations(ref).length > 0;
}

export function keyOf(ref: ElementRef): string {
  return elementKey(ref.type, ref.id);
}

/* ---------------------------------------------------------------------------
   Drawing-related operations (connect, reverse, merge). Pure graph edits.
   ------------------------------------------------------------------------- */

/** Squared distance from point p to segment ab in a local equirectangular frame. */
function localSegmentDistance(
  p: { lat: number; lon: number },
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const k = Math.cos((p.lat * Math.PI) / 180);
  const px = p.lon * k;
  const ax = a.lon * k;
  const bx = b.lon * k;
  const dx = bx - ax;
  const dy = b.lat - a.lat;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (p.lat - a.lat) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), p.lat - (a.lat + t * dy));
}

/**
 * Insert an existing node into a way at the segment closest to the node, so a
 * drawn line can join a road mid-way (iD/JOSM "connect"). Returns false when
 * the node is already adjacent there or the way is unusable.
 */
export function insertNodeInWay(graph: Graph, wayId: OsmId, nodeId: OsmId): boolean {
  const way = graph.way(wayId);
  const node = graph.node(nodeId);
  if (!way || !node || way.nodes.length < 2) return false;
  let bestIndex = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < way.nodes.length - 1; i++) {
    const a = graph.node(way.nodes[i]);
    const b = graph.node(way.nodes[i + 1]);
    if (!a || !b) continue;
    const distance = localSegmentDistance(node, a, b);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }
  if (bestIndex < 0) return false;
  if (way.nodes[bestIndex] === nodeId || way.nodes[bestIndex + 1] === nodeId) return false;
  way.nodes.splice(bestIndex + 1, 0, nodeId);
  return true;
}

const flipValue = (value: string): string => {
  switch (value) {
    case 'yes': case 'true': case '1': return '-1';
    case '-1': case 'reverse': return 'yes';
    case 'forward': return 'backward';
    case 'backward': return 'forward';
    case 'up': return 'down';
    case 'down': return 'up';
    case 'left': return 'right';
    case 'right': return 'left';
    default: return value;
  }
};

/** Reverse a way's direction and flip direction-dependent tags, like iD's "Reverse". */
export function reverseWay(graph: Graph, wayId: OsmId): boolean {
  const way = graph.way(wayId);
  if (!way || way.nodes.length < 2) return false;
  way.nodes.reverse();
  const tags: Tags = {};
  for (const [key, value] of Object.entries(way.tags)) {
    let nextKey = key;
    let nextValue = value;
    if (key === 'oneway' || key === 'direction' || key === 'incline' || key === 'side') nextValue = flipValue(value);
    if (key === 'incline' && /^-?\d+(\.\d+)?%?$/.test(value)) nextValue = value.startsWith('-') ? value.slice(1) : `-${value}`;
    if (/:forward$/.test(key)) nextKey = key.replace(/:forward$/, ':backward');
    else if (/:backward$/.test(key)) nextKey = key.replace(/:backward$/, ':forward');
    tags[nextKey] = nextValue;
  }
  way.tags = tags;
  return true;
}

/**
 * Merge two nodes into one at the position of `target` (the node the user dropped
 * onto). The older server node survives so OSM history is preserved. Refuses when
 * tags conflict or a way would collapse. Returns the surviving node id.
 */
export function mergeNodes(graph: Graph, targetId: OsmId, draggedId: OsmId): OsmId | undefined {
  if (targetId === draggedId) return undefined;
  const target = graph.node(targetId);
  const dragged = graph.node(draggedId);
  if (!target || !dragged) return undefined;

  for (const [key, value] of Object.entries(dragged.tags)) {
    if (key in target.tags && target.tags[key] !== value) return undefined;
  }

  let keepId = targetId;
  let dropId = draggedId;
  if (draggedId > 0 && (targetId < 0 || draggedId < targetId)) {
    keepId = draggedId;
    dropId = targetId;
  }
  const keep = graph.node(keepId)!;
  const drop = graph.node(dropId)!;

  // Dry run so a refusal leaves the graph untouched.
  const rewrites = new Map<OsmId, OsmId[]>();
  for (const way of graph.parentWays(dropId).concat(graph.parentWays(keepId))) {
    const mapped = way.nodes.map((id) => (id === dropId ? keepId : id));
    const collapsed = mapped.filter((id, index) => index === 0 || id !== mapped[index - 1]);
    const closed = collapsed.length > 1 && collapsed[0] === collapsed.at(-1);
    const distinct = new Set(collapsed).size;
    if (distinct < 2 || (closed && distinct < 3)) return undefined;
    rewrites.set(way.id, collapsed);
  }

  keep.lat = target.lat;
  keep.lon = target.lon;
  keep.tags = { ...drop.tags, ...keep.tags };
  for (const [wayId, nodes] of rewrites) {
    const way = graph.way(wayId);
    if (way) way.nodes = nodes;
  }
  for (const relation of graph.ofType('relation')) {
    for (const member of relation.members) {
      if (member.type === 'node' && member.ref === dropId) member.ref = keepId;
    }
  }
  graph.delete('node', dropId);
  return keepId;
}

/** Insert a brand-new vertex into a way at a given position (used by midpoint handles). */
export function addVertexToWay(graph: Graph, wayId: OsmId, index: number, lat: number, lon: number): OsmId | undefined {
  const way = graph.way(wayId);
  if (!way || index < 1 || index > way.nodes.length - 1) return undefined;
  const id = addNode(graph, lat, lon);
  way.nodes.splice(index, 0, id);
  return id;
}

/** Apply retained indices to an open way without dropping tagged, shared or relation-member nodes. */
export function simplifyWay(graph: Graph, wayId: OsmId, retainedIndices: number[]): boolean {
  const way = graph.way(wayId);
  if (!way || graph.isClosed(way) || way.nodes.length < 3) return false;

  const keep = new Set([0, way.nodes.length - 1, ...retainedIndices]);
  const targetNodeIds = new Set(way.nodes);
  const sharedNodeIds = new Set<OsmId>();
  for (const candidate of graph.ofType('way')) {
    if (candidate.id === wayId) continue;
    for (const id of candidate.nodes) {
      if (targetNodeIds.has(id)) sharedNodeIds.add(id);
    }
  }

  const directlyReferencedNodes = new Set(
    [...graph.ofType('relation')].flatMap((relation) =>
      relation.members
        .filter((member) => member.type === 'node')
        .map((member) => member.ref),
    ),
  );

  way.nodes.forEach((id, index) => {
    const hasTags = Object.keys(graph.node(id)?.tags ?? {}).length > 0;
    if (hasTags || sharedNodeIds.has(id) || directlyReferencedNodes.has(id)) {
      keep.add(index);
    }
  });

  const next = [...keep]
    .filter((index) => Number.isInteger(index) && index >= 0 && index < way.nodes.length)
    .sort((a, b) => a - b)
    .map((index) => way.nodes[index]);
  if (next.length < 2 || next.length >= way.nodes.length) return false;

  way.nodes = next;
  return true;
}
