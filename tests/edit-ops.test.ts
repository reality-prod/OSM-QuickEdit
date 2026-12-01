import { describe, expect, it } from 'vitest';
import { Graph } from '../src/core/graph';
import { addArea, addNode, addVertexToWay, addWay, insertNodeInWay, mergeNodes, reverseWay } from '../src/core/operations';
import { createNode } from '../src/core/types';

describe('insertNodeInWay', () => {
  it('inserts at the closest segment of a bent way', () => {
    const g = new Graph();
    const [a, b, c] = [addNode(g, 0, 0), addNode(g, 0, 1), addNode(g, 1, 1)];
    const way = addWay(g, [a, b, c]);
    const n = addNode(g, 0.5, 1.001);
    expect(insertNodeInWay(g, way, n)).toBe(true);
    expect(g.way(way)!.nodes).toEqual([a, b, n, c]);
  });

  it('is a no-op when the node is already adjacent', () => {
    const g = new Graph();
    const [a, b] = [addNode(g, 0, 0), addNode(g, 0, 1)];
    const way = addWay(g, [a, b]);
    expect(insertNodeInWay(g, way, a)).toBe(false);
    expect(g.way(way)!.nodes).toEqual([a, b]);
  });
});

describe('reverseWay', () => {
  it('reverses nodes and flips oneway and directional tags', () => {
    const g = new Graph();
    const [a, b, c] = [addNode(g, 0, 0), addNode(g, 0, 1), addNode(g, 0, 2)];
    const way = addWay(g, [a, b, c], { highway: 'residential', oneway: 'yes', 'cycleway:forward': 'lane', incline: 'up' });
    expect(reverseWay(g, way)).toBe(true);
    const w = g.way(way)!;
    expect(w.nodes).toEqual([c, b, a]);
    expect(w.tags.oneway).toBe('-1');
    expect(w.tags['cycleway:backward']).toBe('lane');
    expect(w.tags['cycleway:forward']).toBeUndefined();
    expect(w.tags.incline).toBe('down');
    reverseWay(g, way);
    expect(g.way(way)!.tags.oneway).toBe('yes');
  });
});

describe('mergeNodes', () => {
  it('joins a dragged node into the target, rewriting ways and keeping the older id', () => {
    const g = new Graph();
    g.set({ ...createNode(100, 0, 1), version: 3 });
    const a = addNode(g, 0, 0);
    const w1 = addWay(g, [a, 100]);
    const dragged = addNode(g, 5, 5);
    const end = addNode(g, 5, 6);
    const w2 = addWay(g, [dragged, end]);
    const survivor = mergeNodes(g, 100, dragged);
    expect(survivor).toBe(100);
    expect(g.node(dragged)).toBeUndefined();
    expect(g.way(w2)!.nodes).toEqual([100, end]);
    expect(g.way(w1)!.nodes).toEqual([a, 100]);
    expect(g.node(100)!.lat).toBe(0);
    expect(g.parentWays(100)).toHaveLength(2);
  });

  it('keeps an existing server node and moves it onto a new target', () => {
    const g = new Graph();
    g.set({ ...createNode(7, 3, 3), version: 2 });
    const target = addNode(g, 1, 1);
    expect(mergeNodes(g, target, 7)).toBe(7);
    expect(g.node(7)).toMatchObject({ lat: 1, lon: 1 });
    expect(g.node(target)).toBeUndefined();
  });

  it('refuses conflicting tags and ways that would collapse', () => {
    const g = new Graph();
    const x = addNode(g, 0, 0, { name: 'A' });
    const y = addNode(g, 0, 1, { name: 'B' });
    expect(mergeNodes(g, x, y)).toBeUndefined();

    const p = addNode(g, 0, 0);
    const q = addNode(g, 0, 1);
    const r = addNode(g, 1, 1);
    const tri = addArea(g, [p, q, r]);
    expect(mergeNodes(g, p, q)).toBeUndefined(); // triangle would collapse to a line
    expect(g.way(tri)!.nodes).toHaveLength(4);
    expect(g.node(q)).toBeDefined();
  });
});

describe('addVertexToWay', () => {
  it('adds a new vertex at an index', () => {
    const g = new Graph();
    const way = addWay(g, [addNode(g, 0, 0), addNode(g, 0, 2)]);
    const id = addVertexToWay(g, way, 1, 0, 1)!;
    expect(g.way(way)!.nodes[1]).toBe(id);
    expect(addVertexToWay(g, way, 0, 0, 0)).toBeUndefined();
  });
});
