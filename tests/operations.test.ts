import { describe, expect, it } from 'vitest';
import { Graph } from '../src/core/graph';
import {
  addArea,
  addNode,
  addRelation,
  addRelationMember,
  deleteElement,
  duplicateElement,
  mergeWays,
  setTag,
  setTags,
  splitWay,
  squareWay, simplifyWay,
} from '../src/core/operations';
import { createNode, createWay } from '../src/core/types';

describe('editing operations', () => {
  it('creates closed areas and manages tags', () => {
    const graph = new Graph();
    const ids = [addNode(graph, 0, 0), addNode(graph, 0, 1), addNode(graph, 1, 1)];
    const area = addArea(graph, ids, { building: 'yes' });
    expect(graph.way(area)!.nodes.at(-1)).toBe(ids[0]);
    expect(graph.isClosed(graph.way(area)!)).toBe(true);

    setTag(graph, { type: 'way', id: area }, 'name', 'Town Hall');
    setTags(graph, { type: 'way', id: area }, { building: 'church', name: 'St. Mark' });
    expect(graph.way(area)!.tags).toEqual({ building: 'church', name: 'St. Mark' });
  });

  it('deletes orphan nodes and empty relations', () => {
    const graph = Graph.from([
      createNode(1, 0, 0),
      createNode(2, 0, 1),
      createWay(3, [1, 2], { highway: 'service' }),
    ]);
    addRelation(graph, [{ type: 'way', ref: 3, role: '' }], { type: 'route' });
    deleteElement(graph, { type: 'node', id: 1 });
    expect(graph.has('way', 3)).toBe(false);
    expect(graph.has('node', 2)).toBe(true);
    expect([...graph.ofType('relation')]).toHaveLength(0);
  });

  it('splits and merges ways without losing tags', () => {
    const graph = Graph.from([
      createNode(1, 0, 0),
      createNode(2, 0, 1),
      createNode(3, 0, 2),
      createWay(10, [1, 2, 3], { highway: 'residential' }),
    ]);
    const split = splitWay(graph, 10, 2)!;
    expect(split).toHaveLength(2);
    expect(graph.has('way', 10)).toBe(false);
    expect(graph.way(split[0])!.tags).toEqual({ highway: 'residential' });
    expect(mergeWays(graph, split[0], split[1])).toBeDefined();
  });

  it('squares a four-corner area while keeping it closed', () => {
    const graph = Graph.from([
      createNode(1, 0, 0),
      createNode(2, 0.0001, 0.001),
      createNode(3, 0.0011, 0.0011),
      createNode(4, 0.001, 0.0001),
      createWay(10, [1, 2, 3, 4, 1], { building: 'house' }),
    ]);
    expect(squareWay(graph, 10)).toBe(true);
    const way = graph.way(10)!;
    expect(graph.isClosed(way)).toBe(true);
    expect(way.tags.building).toBe('house');
    const points = graph.wayNodes(way);
    expect(points).toHaveLength(5);
  });

  it('simplifies an open way while preserving shared nodes', () => {
    const graph = Graph.from([
      createNode(1, 0, 0), createNode(2, 0.000001, 0.001), createNode(3, 0, 0.002),
      createNode(4, 0, 0.003), createNode(5, 0.001, 0.002), createNode(6, 0.0005, 0.0015, { highway: 'crossing' }),
      createWay(10, [1, 2, 6, 3, 4], { highway: 'path' }), createWay(11, [3, 5], { highway: 'service' }),
    ]);
    expect(simplifyWay(graph, 10, [0, 4])).toBe(true);
    expect(graph.way(10)!.nodes).toEqual([1, 6, 3, 4]);
    expect(graph.way(11)!.nodes).toEqual([3, 5]);
  });

  it('duplicates elements and adds relation members', () => {
    const graph = Graph.from([createNode(1, 0, 0), createNode(2, 0, 1), createWay(3, [1, 2], { highway: 'path' })]);
    const copy = duplicateElement(graph, { type: 'way', id: 3 }, 0.001, 0.001);
    expect(copy).toBeDefined();
    expect(graph.way(copy!)!.nodes).toHaveLength(2);

    const relation = addRelation(graph, [], { type: 'route' });
    expect(addRelationMember(graph, relation, { type: 'way', ref: 3, role: 'forward' })).toBe(true);
    expect(graph.relation(relation)!.members).toHaveLength(1);
  });
});
