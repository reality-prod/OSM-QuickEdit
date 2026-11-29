import type { OAuthEndpoints } from './oauth';
import { Graph } from '../core/graph';
import { bboxArea } from '../core/geometry';
import { type Bounds, type Change, type ElementType, type OsmId, type Tags } from '../core/types';
import { parseDiffResult, type DiffResult } from '../core/xml';
import { parseOsmXml, serializeChangesetTags, serializeOsmChange } from '../wasm/bridge';

export class OsmApiError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(message: string, status: number, body = '') {
    super(message);
    this.name = 'OsmApiError';
    this.status = status;
    this.body = body;
  }
}

export class OsmConflictError extends OsmApiError {
  readonly conflicts: DiffResult[];

  constructor(message: string, status: number, body: string, conflicts: DiffResult[]) {
    super(message, status, body);
    this.name = 'OsmConflictError';
    this.conflicts = conflicts;
  }
}

export interface ApiCapabilities {
  maxWayNodes: number;
  maxChangesetElements: number;
  status: { database: string; api: string; gpx: string };
  imageryBlacklist: RegExp[];
}

export interface OsmUser {
  id: number;
  displayName: string;
  changesets: number;
}

export interface OsmChangesetInfo {
  id: number;
  tags: Tags;
  open: boolean;
  user?: string;
  createdAt?: string;
}

interface RequestOptions {
  method?: 'GET' | 'PUT' | 'POST' | 'DELETE';
  body?: string;
  auth?: boolean;
  retries?: number;
  signal?: AbortSignal;
}


function verifyDiffResult(changes: Change[], result: DiffResult[], responseBody: string): void {
  const entries = new Map(result.map((entry) => [`${entry.type}/${entry.oldId}`, entry]));
  for (const change of changes) {
    if (change.action === 'delete') continue;
    const key = `${change.element.type}/${change.element.id}`;
    const entry = entries.get(key);
    if (!entry || entry.newId === undefined || entry.version === undefined) {
      throw new OsmApiError(
        `OSM returned success but its diffResult is missing the new ID/version for ${key}. The server may have accepted the upload; check the changeset before attempting another upload.`,
        502,
        responseBody,
      );
    }
    if (change.action === 'create' && (change.element.id >= 0 || entry.newId <= 0)) {
      throw new OsmApiError(
        `OSM returned an invalid ID mapping for newly created ${key}. Check the changeset before attempting another upload.`,
        502,
        responseBody,
      );
    }
    if (change.action === 'update' && entry.newId !== change.element.id) {
      throw new OsmApiError(
        `OSM returned an unexpected ID mapping for modified ${key}. Check the changeset before attempting another upload.`,
        502,
        responseBody,
      );
    }
  }
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** OSM API v0.6 client. Every network request to OSM goes through this class. */
export class OsmApiClient {
  private capabilitiesCache?: ApiCapabilities;

  constructor(
    readonly endpoints: OAuthEndpoints,
    readonly getAccessToken: () => string | undefined = () => undefined,
    readonly fetchImpl: typeof fetch = fetch.bind(globalThis),
  ) {}

  private async request<T = string>(path: string, options: RequestOptions = {}): Promise<T> {
    const { method = 'GET', body, auth = false, retries = 2, signal } = options;
    const headers: Record<string, string> = {
      Accept: 'application/xml, text/xml, application/json',
    };
    if (body) headers['Content-Type'] = 'text/xml; charset=utf-8';
    if (auth) {
      const token = this.getAccessToken();
      if (!token) throw new OsmApiError('Sign in with OpenStreetMap before uploading changes.', 401);
      headers.Authorization = `Bearer ${token}`;
    }

    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await this.fetchImpl(`${this.endpoints.api}${path}`, { method, headers, body, signal });
      } catch (error) {
        // Read requests are safe to retry. A timed-out write may already have
        // reached OSM, so retrying it could create duplicate or ambiguous edits.
        if (method === 'GET' && attempt < retries && !signal?.aborted) {
          await wait(300 * 2 ** attempt);
          continue;
        }
        const reason = error instanceof Error ? error.message : String(error);
        if (signal?.aborted) throw new OsmApiError('Request was cancelled.', 0, reason);
        if (method !== 'GET') {
          throw new OsmApiError(
            `Network error during ${method} ${path}. OSM may have received this write; check your changesets before retrying manually. (${reason})`,
            0,
            reason,
          );
        }
        throw new OsmApiError(`Network error: ${reason}`, 0, reason);
      }

      if (response.ok) {
        const text = await response.text();
        if (!response.headers.get('content-type')?.toLowerCase().includes('json')) return text as T;
        try {
          return JSON.parse(text) as T;
        } catch {
          throw new OsmApiError('OSM API returned invalid JSON.', response.status, text);
        }
      }

      const text = await response.text();
      const retryableReadStatus = method === 'GET' && [502, 503, 504].includes(response.status);
      if (response.status === 429 && attempt < retries || retryableReadStatus && attempt < retries) {
        const retryHeader = response.headers.get('retry-after')?.trim();
        const retrySeconds = retryHeader ? Number(retryHeader) : NaN;
        const retryAt = retryHeader && !Number.isFinite(retrySeconds) ? Date.parse(retryHeader) : NaN;
        const delay = Number.isFinite(retrySeconds)
          ? retrySeconds * 1000
          : Number.isFinite(retryAt)
            ? Math.max(0, retryAt - Date.now())
            : 300 * 2 ** attempt;
        await wait(Math.min(delay, 30_000));
        continue;
      }
      if (response.status === 409 && path.includes('/upload')) {
        let conflicts: DiffResult[] = [];
        try {
          conflicts = parseDiffResult(text);
        } catch {
          // Some servers return plain text for conflicts.
        }
        throw new OsmConflictError('Another mapper changed these objects in the meantime.', 409, text, conflicts);
      }
      const reason = text.trim().slice(0, 300) || response.statusText;
      throw new OsmApiError(`OSM API ${response.status}: ${reason}`, response.status, text);
    }
  }

  /** Download all OSM objects in a bounding box (max ~0.25 square degrees). */
  async downloadMap(bounds: Bounds): Promise<Graph> {
    const values = [bounds.minLat, bounds.minLon, bounds.maxLat, bounds.maxLon];
    if (
      !values.every(Number.isFinite) ||
      bounds.minLat < -90 ||
      bounds.maxLat > 90 ||
      bounds.minLon < -180 ||
      bounds.maxLon > 180 ||
      bounds.minLat > bounds.maxLat ||
      bounds.minLon > bounds.maxLon
    ) {
      throw new Error('Invalid bounding box. Coordinates must be finite WGS84 values in southwest-to-northeast order.');
    }
    if (bboxArea(bounds) > 0.25) {
      throw new Error('That area is too large for the OSM map API. Zoom in and download a smaller area.');
    }
    const bbox = [bounds.minLon, bounds.minLat, bounds.maxLon, bounds.maxLat].map((n) => n.toFixed(7)).join(',');
    const xml = await this.request<string>(`/map?bbox=${bbox}`);
    return parseOsmXml(xml);
  }

  async downloadElement(type: ElementType, id: OsmId, full = false): Promise<Graph> {
    const suffix = full ? '/full' : '';
    const xml = await this.request<string>(`/${type}/${id}${suffix}`);
    return parseOsmXml(xml);
  }

  async downloadMany(type: ElementType, ids: OsmId[]): Promise<Graph> {
    if (ids.length === 0) return new Graph();
    const param = `${type}s=${ids.join(',')}`;
    const xml = await this.request<string>(`/${type}s?${param}`);
    return parseOsmXml(xml);
  }

  async getCapabilities(): Promise<ApiCapabilities> {
    if (this.capabilitiesCache) return this.capabilitiesCache;
    const data = await this.request<{
      api?: {
        waynodes?: { maximum?: number };
        changesets?: { maximum_elements?: number };
        status?: { database?: string; api?: string; gpx?: string };
      };
      policy?: { imagery?: { blacklist?: Array<{ regex: string }> } };
    }>('/capabilities.json');
    this.capabilitiesCache = {
      maxWayNodes: data.api?.waynodes?.maximum ?? 2000,
      maxChangesetElements: data.api?.changesets?.maximum_elements ?? 10_000,
      status: {
        database: data.api?.status?.database ?? 'unknown',
        api: data.api?.status?.api ?? 'unknown',
        gpx: data.api?.status?.gpx ?? 'unknown',
      },
      imageryBlacklist: (data.policy?.imagery?.blacklist ?? []).flatMap((entry) => {
        try {
          return [new RegExp(entry.regex)];
        } catch {
          return [];
        }
      }),
    };
    return this.capabilitiesCache;
  }

  /** Reject oversized or malformed diffs before opening a changeset. */
  private async assertUploadLimits(changes: Change[]): Promise<void> {
    const capabilities = await this.getCapabilities();
    if (changes.length > capabilities.maxChangesetElements) {
      throw new OsmApiError(
        `This upload contains ${changes.length} objects, exceeding the server limit of ${capabilities.maxChangesetElements}. Split the edit into smaller changesets.`,
        413,
      );
    }

    const seen = new Set<string>();
    for (const change of changes) {
      const { type, id } = change.element;
      const key = `${type}/${id}`;
      if (seen.has(key)) throw new OsmApiError(`The upload contains duplicate changes for ${key}.`, 400);
      seen.add(key);
      if (!Number.isSafeInteger(id)) throw new OsmApiError(`The upload contains an invalid OSM ID for ${key}.`, 400);
      if (change.action === 'create' ? id >= 0 : id <= 0) {
        throw new OsmApiError(
          `Invalid OSM ID ${id} for ${change.action} ${type}; new objects must use negative IDs and server objects positive IDs.`,
          400,
        );
      }
      if (
        change.action !== 'delete' &&
        change.element.type === 'way' &&
        change.element.nodes.length > capabilities.maxWayNodes
      ) {
        throw new OsmApiError(
          `Way ${id} contains ${change.element.nodes.length} nodes, exceeding the server limit of ${capabilities.maxWayNodes}.`,
          413,
        );
      }
    }
  }

  async getUser(): Promise<OsmUser> {
    const data = await this.request<{
      user?: { id?: number; display_name?: string; changesets?: { count?: number } };
    }>('/user/details.json', { auth: true });
    return {
      id: data.user?.id ?? 0,
      displayName: data.user?.display_name ?? 'Mapper',
      changesets: data.user?.changesets?.count ?? 0,
    };
  }

  async getChangeset(id: number): Promise<OsmChangesetInfo | undefined> {
    try {
      const data = await this.request<{
        changeset?: {
          id?: number;
          tags?: Tags;
          open?: boolean;
          user?: string;
          created_at?: string;
        };
      }>(`/changeset/${id}.json`);
      const cs = data.changeset;
      if (!cs) return undefined;
      return {
        id: cs.id ?? id,
        tags: cs.tags ?? {},
        open: Boolean(cs.open),
        ...(cs.user ? { user: cs.user } : {}),
        ...(cs.created_at ? { createdAt: cs.created_at } : {}),
      };
    } catch (error) {
      if (error instanceof OsmApiError && error.status === 404) return undefined;
      throw error;
    }
  }

  async createChangeset(tags: Tags): Promise<number> {
    const id = await this.request<string>('/changeset/create', {
      method: 'PUT',
      body: serializeChangesetTags({ created_by: 'QuickEdit', ...tags }),
      auth: true,
    });
    const parsed = Number(id.trim());
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      throw new OsmApiError(`Invalid changeset ID returned by OSM: ${id}`, 502, id);
    }
    return parsed;
  }

  /** Upload a diff. Returns the diffResult so local ids/versions can be reconciled. */
  async uploadChanges(changesetId: number, changes: Change[]): Promise<DiffResult[]> {
    if (changes.length === 0) return [];
    await this.assertUploadLimits(changes);
    const xml = serializeOsmChange(changes, changesetId);
    const result = await this.request<string>(`/changeset/${changesetId}/upload`, {
      method: 'POST',
      body: xml,
      auth: true,
    });
    let parsed: DiffResult[];
    try {
      parsed = parseDiffResult(result);
      verifyDiffResult(changes, parsed, result);
    } catch (error) {
      if (error instanceof OsmApiError) throw error;
      throw new OsmApiError(
        `OSM accepted the upload request but returned an invalid diffResult. Check the changeset before attempting another upload. ${error instanceof Error ? error.message : String(error)}`,
        502,
        result,
      );
    }
    return parsed;
  }

  async closeChangeset(changesetId: number): Promise<void> {
    await this.request<string>(`/changeset/${changesetId}/close`, { method: 'PUT', body: '', auth: true });
  }

  /** Full changeset lifecycle: open → upload → close (close still runs on failure). */
  async commit(
    tags: Tags,
    changes: Change[],
  ): Promise<{ changesetId: number; result: DiffResult[]; closeError?: string }> {
    if (changes.length === 0) throw new OsmApiError('There are no edits to upload.', 400);
    // Check limits before creating a changeset, so rejected batches do not leave
    // empty changesets behind. uploadChanges reuses the cached capabilities.
    await this.assertUploadLimits(changes);
    const changesetId = await this.createChangeset(tags);
    let result: DiffResult[];
    try {
      result = await this.uploadChanges(changesetId, changes);
    } catch (error) {
      // The upload result is authoritative. Try to close the changeset, but do
      // not replace the original upload/conflict error with a close error.
      await this.closeChangeset(changesetId).catch(() => undefined);
      throw error;
    }

    try {
      await this.closeChangeset(changesetId);
      return { changesetId, result };
    } catch (error) {
      // Upload succeeded. Surface a cleanup problem to the caller rather than
      // pretending the entire commit failed and encouraging a duplicate upload.
      return {
        changesetId,
        result,
        closeError: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
