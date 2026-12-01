import { describe, expect, it } from 'vitest';
import { Graph } from '../src/core/graph';
import { addNode, addWay } from '../src/core/operations';
import { type Draft, canFinish, commitDraft, findContinuable, isDraftValid } from '../src/core/drawing';

const newPoint = (lat: number, lon: number) => ({ kind: 'new' as const, lat, lon });

describe('commitDraft', () => {
  it('creates a closed ring for an area and does not duplicate the first node', () => {
    const graph = new Graph();
    const draft: Draft = { tool: 'area', points: [newPoint(0, 0), newPoint(0, 1), newPoint(1, 1), newPoint(1, 0)] };
    const id = commitDraft(graph, draft, { building: 'yes' })!;
    const way = graph.way(id)!;
    expect(way.nodes).toHaveLength(5);
    expect(way.nodes[0]).toBe(way.nodes[4]);
    expect(new Set(way.nodes).size).toBe(4);
    expect(graph.isClosed(way)).toBe(true);
    expect(way.tags).toEqual({ building: 'yes' });
  });

  it('refuses an area with fewer than three vertices, and a line with fewer than two', () => {
    const graph = new Graph();
    expect(commitDraft(graph, { tool: 'area', points: [newPoint(0, 0), newPoint(0, 1)] })).toBeUndefined();
    expect(commitDraft(graph, { tool: 'line', points: [newPoint(0, 0)] })).toBeUndefined();
    expect(graph.size).toBe(0);
    expect(canFinish({ tool: 'area', points: [newPoint(0, 0), newPoint(0, 1)] })).toBe(false);
    expect(canFinish({ tool: 'line', points: [newPoint(0, 0), newPoint(0, 1)] })).toBe(true);
  });

  it('closes a line back onto its first vertex when marked closed', () => {
    const graph = new Graph();
    const id = commitDraft(graph, { tool: 'line', closed: true, points: [newPoint(0, 0), newPoint(0, 1), newPoint(1, 1)] })!;
    const way = graph.way(id)!;
    expect(way.nodes).toHaveLength(4);
    expect(graph.isClosed(way)).toBe(true);
  });

  it('connects to an existing node instead of creating a duplicate', () => {
    const graph = new Graph();
    const shared = addNode(graph, 0, 0);
    const id = commitDraft(graph, { tool: 'line', points: [{ kind: 'node', id: shared }, newPoint(0, 1)] })!;
    expect(graph.way(id)!.nodes[0]).toBe(shared);
    expect(graph.parentWays(shared)).toHaveLength(1);
    expect(graph.size).toBe(3); // shared node + 1 new node + way
  });

  it('inserts a vertex into an existing way when the draft lands on it', () => {
    const graph = new Graph();
    const a = addNode(graph, 0, 0);
    const b = addNode(graph, 0, 2);
    const road = addWay(graph, [a, b], { highway: 'residential' });
    const id = commitDraft(graph, {
      tool: 'line',
      points: [{ kind: 'edge', wayId: road, lat: 0, lon: 1 }, newPoint(1, 1)],
    })!;
    const roadNodes = graph.way(road)!.nodes;
    expect(roadNodes).toHaveLength(3);
    expect(roadNodes[0]).toBe(a);
    expect(roadNodes[2]).toBe(b);
    expect(graph.way(id)!.nodes[0]).toBe(roadNodes[1]);
  });

  it('handles two vertices landing on the same segment in order', () => {
    const graph = new Graph();
    const a = addNode(graph, 0, 0);
    const b = addNode(graph, 0, 4);
    const road = addWay(graph, [a, b]);
    commitDraft(graph, {
      tool: 'line',
      points: [
        { kind: 'edge', wayId: road, lat: 0, lon: 1 },
        newPoint(1, 2),
        { kind: 'edge', wayId: road, lat: 0, lon: 3 },
      ],
    });
    const lons = graph.wayNodes(graph.way(road)!).map((node) => node.lon);
    expect(lons).toEqual([0, 1, 3, 4]);
  });

  it('continues an existing way from its end and from its start', () => {
    const graph = new Graph();
    const a = addNode(graph, 0, 0);
    const b = addNode(graph, 0, 1);
    const road = addWay(graph, [a, b], { highway: 'path' });

    commitDraft(graph, { tool: 'line', continues: { wayId: road, atStart: false }, points: [{ kind: 'node', id: b }, newPoint(0, 2)] });
    expect(graph.way(road)!.nodes).toHaveLength(3);
    expect(graph.way(road)!.nodes[0]).toBe(a);

    commitDraft(graph, {
      tool: 'line',
      continues: { wayId: road, atStart: true },
      points: [{ kind: 'node', id: a }, newPoint(0, -1), newPoint(0, -2)],
    });
    const lons = graph.wayNodes(graph.way(road)!).map((node) => node.lon);
    expect(lons).toEqual([-2, -1, 0, 1, 2]);
    expect(graph.way(road)!.tags).toEqual({ highway: 'path' });
  });

  it('does not duplicate a node clicked twice in a row', () => {
    const graph = new Graph();
    const a = addNode(graph, 0, 0);
    const id = commitDraft(graph, { tool: 'line', points: [{ kind: 'node', id: a }, { kind: 'node', id: a }, newPoint(0, 1)] })!;
    expect(graph.way(id)!.nodes).toHaveLength(2);
  });
});

describe('findContinuable', () => {
  it('finds the single open way ending at a node, and nothing at a junction or in a ring', () => {
    const graph = new Graph();
    const a = addNode(graph, 0, 0);
    const b = addNode(graph, 0, 1);
    const c = addNode(graph, 1, 1);
    addWay(graph, [a, b]);
    expect(findContinuable(graph, a)?.atStart).toBe(true);
    expect(findContinuable(graph, b)?.atStart).toBe(false);
    addWay(graph, [b, c]);
    expect(findContinuable(graph, b)).toBeUndefined(); // junction: ambiguous
    addWay(graph, [a, b, c, a]);
    expect(findContinuable(graph, c)).toBeDefined(); // ring does not count, [b,c] ends at c
  });
});

describe('isDraftValid', () => {
  it('flags drafts that point at deleted nodes', () => {
    const graph = new Graph();
    const a = addNode(graph, 0, 0);
    const draft: Draft = { tool: 'line', points: [{ kind: 'node', id: a }, newPoint(0, 1)] };
    expect(isDraftValid(graph, draft)).toBe(true);
    graph.delete('node', a);
    expect(isDraftValid(graph, draft)).toBe(false);
  });
});
