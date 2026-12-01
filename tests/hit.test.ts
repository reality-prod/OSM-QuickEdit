import { describe, expect, it } from 'vitest';
import { Graph } from '../src/core/graph';
import { addArea, addNode, addWay } from '../src/core/operations';
import { hitTest, midpointsOf, pointInPolygon, type PointOf } from '../src/core/hit';

/** 1 degree = 100px, y flipped like a screen. */
const pointOf: PointOf = (node) => ({ x: node.lon * 100, y: -node.lat * 100 });

function scene() {
  const graph = new Graph();
  const a = addNode(graph, 0, 0);
  const b = addNode(graph, 0, 2);
  const road = addWay(graph, [a, b], { highway: 'residential' });
  const ring = [addNode(graph, 1, 0), addNode(graph, 1, 2), addNode(graph, 3, 2), addNode(graph, 3, 0)];
  const building = addArea(graph, ring, { building: 'yes' });
  return { graph, a, b, road, ring, building };
}

describe('hitTest', () => {
  it('prefers a vertex over the edge it sits on', () => {
    const { graph, a } = scene();
    const hit = hitTest(graph, pointOf, { x: 2, y: 1 });
    expect(hit?.kind).toBe('vertex');
    expect(hit?.kind === 'vertex' && hit.node.id).toBe(a);
  });

  it('reports the exact insert position on an edge', () => {
    const { graph, road } = scene();
    const hit = hitTest(graph, pointOf, { x: 100, y: 3 });
    expect(hit?.kind).toBe('edge');
    if (hit?.kind === 'edge') {
      expect(hit.way.id).toBe(road);
      expect(hit.index).toBe(1);
      expect(hit.lon).toBeCloseTo(1, 5);
      expect(hit.lat).toBeCloseTo(0, 5);
    }
  });

  it('selects an area from its inside band but not from deep in the middle', () => {
    const { graph, building } = scene();
    // The square spans y from -100 to -300 and x 0..200. Inside-edge band.
    expect(hitTest(graph, pointOf, { x: 100, y: -112 })).toMatchObject({ kind: 'area' });
    const hit = hitTest(graph, pointOf, { x: 100, y: -112 });
    expect(hit?.kind === 'area' && hit.way.id).toBe(building);
    expect(hitTest(graph, pointOf, { x: 100, y: -200 }, { areaBand: 22 })).toBeUndefined();
  });

  it('respects the node filter, exclusions and nothing-hit', () => {
    const { graph, a } = scene();
    expect(hitTest(graph, pointOf, { x: 0, y: 0 }, { nodeFilter: () => false })?.kind).toBe('edge');
    expect(hitTest(graph, pointOf, { x: 0, y: 0 }, { excludeNodes: new Set([a]) })?.kind).toBe('edge');
    expect(hitTest(graph, pointOf, { x: 500, y: 500 })).toBeUndefined();
  });

  it('chooses the smallest area when areas overlap', () => {
    const graph = new Graph();
    const big = addArea(graph, [addNode(graph, 0, 0), addNode(graph, 0, 10), addNode(graph, 10, 10), addNode(graph, 10, 0)]);
    const small = addArea(graph, [addNode(graph, 1, 0.1), addNode(graph, 1, 0.5), addNode(graph, 1.4, 0.5), addNode(graph, 1.4, 0.1)]);
    const hit = hitTest(graph, pointOf, { x: 30, y: -125 });
    expect(big).not.toBe(small);
    expect(hit?.kind === 'area' && hit.way.id).toBe(small);
  });
});

describe('midpointsOf', () => {
  it('offers handles only for segments that are long enough on screen', () => {
    const { graph, road } = scene();
    const way = graph.way(road)!;
    expect(midpointsOf(graph, way, pointOf)).toHaveLength(1);
    expect(midpointsOf(graph, way, pointOf)[0].pt.x).toBeCloseTo(100);
    expect(midpointsOf(graph, way, pointOf, 500)).toHaveLength(0);
  });
});

describe('pointInPolygon', () => {
  it('works for a simple square', () => {
    const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    expect(pointInPolygon({ x: 5, y: 5 }, square)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, square)).toBe(false);
  });
});
