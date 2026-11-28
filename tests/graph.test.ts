import { describe, expect, it } from 'vitest';
import { Graph } from '../src/core/graph';
import { createNode, createRelation, createWay } from '../src/core/types';

describe('Graph', () => {
  it('tracks topology and negative IDs', () => {
    const graph = new Graph();
    const a = graph.nextId('node');
    const b = graph.nextId('node');
    graph.set(createNode(a, 48.1, 2.3)).set(createNode(b, 48.2, 2.4));
    graph.set(createWay(graph.nextId('way'), [a, b], { highway: 'footway' }));

    expect(a).toBe(-1);
    expect(b).toBe(-2);
    expect(graph.parentWays(a)).toHaveLength(1);
    expect(graph.bounds()).toEqual({ minLat: 48.1, minLon: 2.3, maxLat: 48.2, maxLon: 2.4 });

    const clone = graph.clone();
    clone.node(a)!.lat = 49;
    expect(graph.node(a)!.lat).toBe(48.1);
  });

  it('finds parent relations through ways', () => {
    const graph = Graph.from([
      createNode(1, 0, 0),
      createNode(2, 0, 1),
      createWay(3, [1, 2], { highway: 'residential' }),
      createRelation(4, [{ type: 'way', ref: 3, role: '' }], { type: 'route' }),
    ]);
    expect(graph.parentRelations({ type: 'node', id: 1 }).map((relation) => relation.id)).toEqual([4]);
    expect(graph.isClosed(graph.way(3)!)).toBe(false);
  });
});
