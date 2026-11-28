import { describe, expect, it } from 'vitest';
import { Graph } from '../src/core/graph';
import { searchGraph } from '../src/core/search';
import { createNode, createWay } from '../src/core/types';

const graph = Graph.from([
  { ...createNode(1, 0, 0), tags: { amenity: 'cafe', name: 'Leaf & Bean' } },
  { ...createNode(2, 0, 1), tags: { amenity: 'bench' } },
  createWay(3, [1, 2], { highway: 'residential', name: 'Maple Street' }),
]);

describe('searchGraph', () => {
  it('matches tag equality, type, id and free text', () => {
    expect([...searchGraph(graph, 'amenity=cafe').keys]).toEqual(['node/1']);
    expect([...searchGraph(graph, 'type:way').keys]).toEqual(['way/3']);
    expect([...searchGraph(graph, 'id:3').keys]).toEqual(['way/3']);
    expect([...searchGraph(graph, 'Maple').keys]).toEqual(['way/3']);
  });

  it('supports boolean operators', () => {
    const both = searchGraph(graph, 'amenity=cafe | amenity=bench').keys;
    expect([...both].sort()).toEqual(['node/1', 'node/2']);
    const excluded = searchGraph(graph, '!type:node').keys;
    expect([...excluded]).toEqual(['way/3']);
  });

  it('returns an empty set for blank queries', () => {
    expect(searchGraph(graph, '   ').keys.size).toBe(0);
  });
});
