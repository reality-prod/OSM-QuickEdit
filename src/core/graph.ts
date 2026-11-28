import {
  type Bounds,
  type ElementRef,
  type ElementType,
  type OsmElement,
  type OsmId,
  type OsmNode,
  type OsmRelation,
  type OsmWay,
  type Tags,
  cloneElement,
  elementKey,
} from './types';

/** An in-memory OSM dataset with topology queries. */
export class Graph {
  private elements = new Map<string, OsmElement>();
  private idCounters: Record<ElementType, OsmId> = { node: -1, way: -1, relation: -1 };

  static from(elements: Iterable<OsmElement>): Graph {
    const graph = new Graph();
    for (const element of elements) graph.set(element);
    return graph;
  }

  get size(): number {
    return this.elements.size;
  }

  get(type: ElementType, id: OsmId): OsmElement | undefined {
    return this.elements.get(elementKey(type, id));
  }

  node(id: OsmId): OsmNode | undefined {
    const el = this.get('node', id);
    return el?.type === 'node' ? el : undefined;
  }

  way(id: OsmId): OsmWay | undefined {
    const el = this.get('way', id);
    return el?.type === 'way' ? el : undefined;
  }

  relation(id: OsmId): OsmRelation | undefined {
    const el = this.get('relation', id);
    return el?.type === 'relation' ? el : undefined;
  }

  has(type: ElementType, id: OsmId): boolean {
    return this.elements.has(elementKey(type, id));
  }

  set(element: OsmElement): this {
    this.elements.set(elementKey(element.type, element.id), element);
    if (element.id < 0) {
      // Keep negative IDs unique and monotonically decreasing.
      this.idCounters[element.type] = Math.min(this.idCounters[element.type], element.id - 1);
    }
    return this;
  }

  delete(type: ElementType, id: OsmId): boolean {
    return this.elements.delete(elementKey(type, id));
  }

  *all(): IterableIterator<OsmElement> {
    yield* this.elements.values();
  }

  *ofType<T extends ElementType>(type: T): IterableIterator<Extract<OsmElement, { type: T }>> {
    for (const element of this.elements.values()) {
      if (element.type === type) yield element as Extract<OsmElement, { type: T }>;
    }
  }

  toArray(): OsmElement[] {
    return [...this.elements.values()].map(cloneElement);
  }

  clone(): Graph {
    return Graph.from(this.toArray());
  }

  nextId(type: ElementType): OsmId {
    const id = this.idCounters[type];
    this.idCounters[type] = id - 1;
    return id;
  }

  /** Ways that reference this node. */
  parentWays(nodeId: OsmId): OsmWay[] {
    const result: OsmWay[] = [];
    for (const way of this.ofType('way')) {
      if (way.nodes.includes(nodeId)) result.push(way);
    }
    return result;
  }

  /** Relations that reference this element directly or through a parent way. */
  parentRelations(ref: ElementRef): OsmRelation[] {
    const refs = new Set<string>([elementKey(ref.type, ref.id)]);
    if (ref.type === 'node') {
      for (const way of this.parentWays(ref.id)) refs.add(elementKey('way', way.id));
    }
    const result: OsmRelation[] = [];
    for (const relation of this.ofType('relation')) {
      if (relation.members.some((m) => refs.has(elementKey(m.type, m.ref)))) result.push(relation);
    }
    return result;
  }

  /** Nodes of a way that exist in this graph. */
  wayNodes(way: OsmWay): OsmNode[] {
    return way.nodes.map((id) => this.node(id)).filter((node): node is OsmNode => !!node);
  }

  bounds(): Bounds | undefined {
    let minLat = Infinity;
    let minLon = Infinity;
    let maxLat = -Infinity;
    let maxLon = -Infinity;
    for (const node of this.ofType('node')) {
      minLat = Math.min(minLat, node.lat);
      maxLat = Math.max(maxLat, node.lat);
      minLon = Math.min(minLon, node.lon);
      maxLon = Math.max(maxLon, node.lon);
    }
    if (!Number.isFinite(minLat)) return undefined;
    return { minLat, minLon, maxLat, maxLon };
  }

  /** True when the way's first and last node are the same (or no nodes). */
  isClosed(way: OsmWay): boolean {
    return way.nodes.length > 0 && way.nodes[0] === way.nodes[way.nodes.length - 1];
  }

  /** Replace all tags of an element with a copy. */
  setTags(ref: ElementRef, tags: Tags): boolean {
    const element = this.get(ref.type, ref.id);
    if (!element) return false;
    element.tags = { ...tags };
    return true;
  }
}
