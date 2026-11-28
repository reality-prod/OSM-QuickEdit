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

export function isReferenced(graph: Graph, ref: ElementRef): boolean {
  return graph.parentWays(ref.id).length > 0 || graph.parentRelations(ref).length > 0;
}

export function keyOf(ref: ElementRef): string {
  return elementKey(ref.type, ref.id);
}
