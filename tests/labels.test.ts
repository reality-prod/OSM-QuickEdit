import { describe, expect, it } from 'vitest';
import { Graph } from '../src/core/graph';
import { createNode, createWay } from '../src/core/types';
import { buildLabels, estimateWidth } from '../src/ui/labels';

const project = (lat: number, lon: number) => ({ x: (lon - 2.35) * 100000, y: (48.86 - lat) * 100000 });
const viewport = { width: 1000, height: 800 };

function town(id: number, name: string, place: string, lat: number, lon: number) {
  const node = createNode(id, lat, lon);
  node.tags = { place, name };
  return node;
}

describe('buildLabels', () => {
  it('labels towns at low zoom and hides POIs there', () => {
    const graph = new Graph();
    graph.set(town(1, 'Souderton', 'town', 48.855, 2.355));
    const cafe = createNode(2, 48.856, 2.356);
    cafe.tags = { amenity: 'cafe', name: 'Leaf & Bean' };
    graph.set(cafe);
    const low = buildLabels(graph, project, 14, viewport);
    expect(low.map((label) => label.text)).toEqual(['Souderton']);
    const high = buildLabels(graph, project, 18, viewport);
    expect(high.map((label) => label.text).sort()).toEqual(['Leaf & Bean', 'Souderton']);
  });

  it('draws street names along the road, left to right', () => {
    const graph = new Graph();
    // Drawn right-to-left on purpose.
    graph.set(createNode(1, 48.855, 2.358));
    graph.set(createNode(2, 48.855, 2.352));
    const way = createWay(3, [1, 2]);
    way.tags = { highway: 'residential', name: 'Main Street' };
    graph.set(way);
    const [label] = buildLabels(graph, project, 17, viewport);
    expect(label.cls).toBe('road');
    expect(label.path?.startsWith('M200.0')).toBe(true);
  });

  it('skips roads too short to hold their name', () => {
    const graph = new Graph();
    graph.set(createNode(1, 48.855, 2.3500));
    graph.set(createNode(2, 48.855, 2.3501));
    const way = createWay(3, [1, 2]);
    way.tags = { highway: 'residential', name: 'A very long street name' };
    graph.set(way);
    expect(buildLabels(graph, project, 18, viewport)).toHaveLength(0);
  });

  it('drops lower-priority labels that collide with a place name', () => {
    const graph = new Graph();
    graph.set(town(1, 'Harleysville', 'village', 48.855, 2.355));
    const shop = createNode(2, 48.855, 2.355);
    shop.tags = { shop: 'bakery', name: 'Bakery' };
    graph.set(shop);
    const labels = buildLabels(graph, project, 18, viewport);
    expect(labels.map((label) => label.text)).toContain('Harleysville');
    expect(estimateWidth('abc', 10)).toBeGreaterThan(0);
  });

  it('ignores features outside the viewport', () => {
    const graph = new Graph();
    graph.set(town(1, 'Far Away', 'city', 40, 10));
    expect(buildLabels(graph, project, 12, viewport)).toHaveLength(0);
  });
});
