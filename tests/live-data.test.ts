// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Graph } from '../src/core/graph';
import { createNode } from '../src/core/types';
import type { Bounds } from '../src/core/types';
import { LiveData, MIN_LOAD_ZOOM, containsBounds, isTooMuchData, padBounds, splitBounds, type LiveStatus } from '../src/editor/liveData';

const view: Bounds = { minLat: 48.85, maxLat: 48.86, minLon: 2.35, maxLon: 2.36 };

describe('bounds helpers', () => {
  it('detects containment, pads and splits', () => {
    const padded = padBounds(view, 0.1);
    expect(containsBounds(padded, view)).toBe(true);
    expect(containsBounds(view, padded)).toBe(false);
    const parts = splitBounds(view);
    expect(parts).toHaveLength(4);
    expect(parts.every((part) => containsBounds(view, part))).toBe(true);
  });

  it('recognises the API "too many nodes" failure', () => {
    expect(isTooMuchData(new Error('OSM API 400: You requested too many nodes (limit is 50000)'))).toBe(true);
    expect(isTooMuchData(new Error('Network error'))).toBe(false);
  });
});

describe('LiveData', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(zoom = MIN_LOAD_ZOOM, download?: (b: Bounds) => Promise<Graph>) {
    const statuses: LiveStatus[] = [];
    const downloaded: Bounds[] = [];
    const merged: number[] = [];
    const live = new LiveData(
      {
        getBounds: () => view,
        getZoom: () => zoom,
        download:
          download ??
          (async (bounds) => {
            downloaded.push(bounds);
            return Graph.from([createNode(1, 48.855, 2.355)]);
          }),
        merge: (graph) => {
          merged.push(graph.size);
          return graph.size;
        },
        onStatus: (status) => statuses.push(status),
      },
      10,
    );
    return { live, statuses, downloaded, merged };
  }

  it('downloads the padded view once and remembers the area', async () => {
    const { live, downloaded, statuses } = setup();
    await live.refresh();
    await live.refresh();
    expect(downloaded).toHaveLength(1);
    expect(containsBounds(downloaded[0], view)).toBe(true);
    expect(statuses.at(-1)).toEqual({ state: 'idle', objects: 1 });
  });

  it('does nothing but explain when zoomed out', async () => {
    const { live, downloaded, statuses } = setup(MIN_LOAD_ZOOM - 1);
    await live.refresh();
    expect(downloaded).toHaveLength(0);
    expect(statuses.at(-1)).toEqual({ state: 'zoom' });
  });

  it('can be switched off', async () => {
    const { live, downloaded, statuses } = setup();
    live.enabled = false;
    await live.refresh();
    expect(downloaded).toHaveLength(0);
    expect(statuses.at(-1)).toEqual({ state: 'off' });
  });

  it('splits the box when the API says there is too much data', async () => {
    const sizes: number[] = [];
    const { live, merged } = setup(MIN_LOAD_ZOOM, async (bounds) => {
      const size = bounds.maxLat - bounds.minLat;
      sizes.push(size);
      if (sizes.length === 1) throw new Error('OSM API 400: You requested too many nodes');
      return Graph.from([createNode(sizes.length, bounds.minLat, bounds.minLon)]);
    });
    await live.refresh();
    expect(sizes).toHaveLength(5); // 1 failed + 4 quadrants
    expect(merged).toHaveLength(4);
  });

  it('reports errors and waits before retrying automatically', async () => {
    let calls = 0;
    const { live, statuses } = setup(MIN_LOAD_ZOOM, async () => {
      calls++;
      throw new Error('Network error: offline');
    });
    await live.refresh();
    expect(statuses.at(-1)).toMatchObject({ state: 'error' });
    await live.refresh();
    expect(calls).toBe(1);
    await live.refresh(true);
    expect(calls).toBe(2);
  });
});
