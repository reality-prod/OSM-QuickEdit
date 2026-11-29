// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { OsmApiClient, OsmConflictError } from '../src/api/client';
import { endpoints } from '../src/api/oauth';
import { createNode } from '../src/core/types';

const jsonResponse = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const xmlResponse = (body: string, status = 200): Response =>
  new Response(body, { status, headers: { 'Content-Type': 'application/xml' } });

describe('OsmApiClient', () => {
  it('downloads a bounding box into a graph', async () => {
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) =>
      xmlResponse('<osm version="0.6"><node id="7" version="1" lat="1" lon="2"/></osm>'),
    );
    const client = new OsmApiClient(endpoints.production, () => 'token', fetchImpl as unknown as typeof fetch);
    const graph = await client.downloadMap({ minLat: 1, minLon: 2, maxLat: 1.01, maxLon: 2.01 });
    expect(graph.node(7)).toMatchObject({ lat: 1, lon: 2, version: 1 });
    expect(fetchImpl.mock.calls[0][0]).toContain('/map?bbox=2.0000000,1.0000000,2.0100000,1.0100000');
  });

  it('rejects oversized bounding boxes before making a request', async () => {
    const fetchImpl = vi.fn(async () => xmlResponse('<osm/>'));
    const client = new OsmApiClient(endpoints.production, undefined, fetchImpl as unknown as typeof fetch);
    await expect(client.downloadMap({ minLat: -1, minLon: -1, maxLat: 1, maxLon: 1 })).rejects.toThrow(/too large/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('opens, uploads to and closes a changeset', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url.split('/api/0.6')[1]}`);
      if (url.endsWith('/capabilities.json')) {
        return jsonResponse({ api: { waynodes: { maximum: 2000 }, changesets: { maximum_elements: 10000 } } });
      }
      if (url.endsWith('/changeset/create')) return xmlResponse('42');
      if (url.endsWith('/upload')) {
        expect(init?.body).toContain('<create>');
        expect(init?.headers).toMatchObject({ Authorization: 'Bearer abc' });
        return xmlResponse('<diffResult><node old_id="-1" new_id="99" new_version="1"/></diffResult>');
      }
      return xmlResponse('');
    });
    const client = new OsmApiClient(endpoints.production, () => 'abc', fetchImpl as unknown as typeof fetch);
    const result = await client.commit({ comment: 'Test' }, [{ action: 'create', element: createNode(-1, 1, 2) }]);
    expect(result.changesetId).toBe(42);
    expect(result.result[0]).toMatchObject({ oldId: -1, newId: 99, version: 1 });
    expect(calls).toEqual([
      'GET /capabilities.json',
      'PUT /changeset/create',
      'POST /changeset/42/upload',
      'PUT /changeset/42/close',
    ]);
  });

  it('raises a conflict error for HTTP 409 on upload', async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      url.endsWith('/capabilities.json')
        ? jsonResponse({ api: { waynodes: { maximum: 2000 }, changesets: { maximum_elements: 10000 } } })
        : xmlResponse('<diffResult><node old_id="1" version="5"/></diffResult>', 409),
    );
    const client = new OsmApiClient(endpoints.production, () => 'abc', fetchImpl as unknown as typeof fetch);
    await expect(client.uploadChanges(1, [{ action: 'update', element: { ...createNode(1, 0, 0), version: 4 } }])).rejects.toBeInstanceOf(
      OsmConflictError,
    );
  });

  it('fetches user details as JSON', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ user: { id: 12, display_name: 'Mapper', changesets: { count: 3 } } }),
    );
    const client = new OsmApiClient(endpoints.production, () => 'abc', fetchImpl as unknown as typeof fetch);
    await expect(client.getUser()).resolves.toEqual({ id: 12, displayName: 'Mapper', changesets: 3 });
  });
});

describe('OSM write retry safety', () => {
  it('does not automatically retry a changeset creation after a network error', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('connection reset after sending request');
    });
    const client = new OsmApiClient(endpoints.production, () => 'abc', fetchImpl as unknown as typeof fetch);

    await expect(client.createChangeset({ comment: 'Retry safety test' })).rejects.toThrow(/may have received this write/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports a close failure separately after a successful upload', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith('/capabilities.json')) {
        return jsonResponse({ api: { waynodes: { maximum: 2000 }, changesets: { maximum_elements: 10000 } } });
      }
      if (url.endsWith('/changeset/create')) return xmlResponse('42');
      if (url.endsWith('/upload')) {
        return xmlResponse('<diffResult><node old_id="-1" new_id="99" new_version="1"/></diffResult>');
      }
      throw new Error('close connection reset');
    });
    const client = new OsmApiClient(endpoints.production, () => 'abc', fetchImpl as unknown as typeof fetch);
    const result = await client.commit({ comment: 'Test' }, [{ action: 'create', element: createNode(-1, 1, 2) }]);

    expect(result.changesetId).toBe(42);
    expect(result.result[0]).toMatchObject({ oldId: -1, newId: 99, version: 1 });
    expect(result.closeError).toMatch(/may have received this write/);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });
});

describe('OSM upload limits', () => {
  it('rejects a batch above the server limit before creating a changeset', async () => {
    const fetchImpl = vi.fn(async (_url: string) =>
      jsonResponse({ api: { waynodes: { maximum: 2000 }, changesets: { maximum_elements: 1 } } }),
    );
    const client = new OsmApiClient(endpoints.production, () => 'abc', fetchImpl as unknown as typeof fetch);
    await expect(
      client.commit(
        { comment: 'Too many edits' },
        [
          { action: 'create', element: createNode(-1, 1, 2) },
          { action: 'create', element: createNode(-2, 2, 3) },
        ],
      ),
    ).rejects.toThrow(/exceeding the server limit/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0][0])).toContain('/capabilities.json');
  });

  it('rejects ways above the server node limit before creating a changeset', async () => {
    const fetchImpl = vi.fn(async (_url: string) =>
      jsonResponse({ api: { waynodes: { maximum: 2 }, changesets: { maximum_elements: 100 } } }),
    );
    const client = new OsmApiClient(endpoints.production, () => 'abc', fetchImpl as unknown as typeof fetch);
    const way = { type: 'way' as const, id: -3, nodes: [-1, -2, -4], tags: {}, version: 0 };
    await expect(
      client.commit({ comment: 'Way too long' }, [{ action: 'create', element: way }]),
    ).rejects.toThrow(/exceeding the server limit/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
