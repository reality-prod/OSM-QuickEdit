import type { Graph } from '../core/graph';
import type { Bounds } from '../core/types';

/** Below this zoom the OSM map API would return far too much data. */
export const MIN_LOAD_ZOOM = 16;
const MAX_REMEMBERED_AREAS = 60;
const MAX_SPLIT_DEPTH = 2;
const RETRY_AFTER_ERROR_MS = 15_000;

export type LiveStatus =
  | { state: 'off' }
  | { state: 'zoom' }
  | { state: 'idle'; objects: number }
  | { state: 'loading' }
  | { state: 'error'; message: string };

export function containsBounds(outer: Bounds, inner: Bounds): boolean {
  return (
    inner.minLat >= outer.minLat &&
    inner.maxLat <= outer.maxLat &&
    inner.minLon >= outer.minLon &&
    inner.maxLon <= outer.maxLon
  );
}

export function padBounds(bounds: Bounds, fraction: number): Bounds {
  const dLat = (bounds.maxLat - bounds.minLat) * fraction;
  const dLon = (bounds.maxLon - bounds.minLon) * fraction;
  return {
    minLat: Math.max(-90, bounds.minLat - dLat),
    maxLat: Math.min(90, bounds.maxLat + dLat),
    minLon: Math.max(-180, bounds.minLon - dLon),
    maxLon: Math.min(180, bounds.maxLon + dLon),
  };
}

export function splitBounds(bounds: Bounds): Bounds[] {
  const midLat = (bounds.minLat + bounds.maxLat) / 2;
  const midLon = (bounds.minLon + bounds.maxLon) / 2;
  return [
    { minLat: bounds.minLat, maxLat: midLat, minLon: bounds.minLon, maxLon: midLon },
    { minLat: bounds.minLat, maxLat: midLat, minLon: midLon, maxLon: bounds.maxLon },
    { minLat: midLat, maxLat: bounds.maxLat, minLon: bounds.minLon, maxLon: midLon },
    { minLat: midLat, maxLat: bounds.maxLat, minLon: midLon, maxLon: bounds.maxLon },
  ];
}

/** True when an API failure means "this box holds too much data — ask for smaller pieces". */
export function isTooMuchData(error: unknown): boolean {
  const text = `${(error as Error)?.message ?? ''} ${(error as { body?: string })?.body ?? ''}`.toLowerCase();
  return text.includes('too many nodes') || text.includes('too large') || text.includes('50000');
}

export interface LiveDataDeps {
  getBounds(): Bounds;
  getZoom(): number;
  download(bounds: Bounds): Promise<Graph>;
  merge(graph: Graph): number;
  onStatus(status: LiveStatus): void;
  onLoaded?(added: number): void;
}

/**
 * Keeps the working copy filled with OSM data for whatever the map is showing,
 * the way iD and Rapid do. Areas are remembered so panning back never re-downloads.
 */
export class LiveData {
  enabled = true;
  private loaded: Bounds[] = [];
  private timer = 0;
  private running = false;
  private rerun = false;
  private lastErrorAt = 0;
  private total = 0;

  constructor(
    private deps: LiveDataDeps,
    private debounceMs = 500,
  ) {}

  /** Call on every map move/zoom. Cheap: work is debounced. */
  schedule(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.refresh(), this.debounceMs);
  }

  /** Forget what was downloaded, e.g. after switching OSM server or discarding changes. */
  reset(): void {
    this.loaded = [];
    this.total = 0;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) void this.refresh(true);
    else this.deps.onStatus({ state: 'off' });
  }

  /** Download whatever part of the current view is still missing. */
  async refresh(force = false): Promise<void> {
    if (!this.enabled) {
      this.deps.onStatus({ state: 'off' });
      return;
    }
    if (this.deps.getZoom() < MIN_LOAD_ZOOM) {
      this.deps.onStatus({ state: 'zoom' });
      return;
    }
    if (this.running) {
      this.rerun = true;
      return;
    }
    if (!force && Date.now() - this.lastErrorAt < RETRY_AFTER_ERROR_MS) return;

    const view = this.deps.getBounds();
    if (this.loaded.some((area) => containsBounds(area, view))) {
      this.deps.onStatus({ state: 'idle', objects: this.total });
      return;
    }

    this.running = true;
    this.deps.onStatus({ state: 'loading' });
    try {
      const added = await this.load(padBounds(view, 0.1), 0);
      this.total += added;
      this.lastErrorAt = 0;
      this.deps.onStatus({ state: 'idle', objects: this.total });
      if (added > 0) this.deps.onLoaded?.(added);
    } catch (error) {
      this.lastErrorAt = Date.now();
      this.deps.onStatus({ state: 'error', message: (error as Error).message || String(error) });
    } finally {
      this.running = false;
      if (this.rerun) {
        this.rerun = false;
        this.schedule();
      }
    }
  }

  private async load(bounds: Bounds, depth: number): Promise<number> {
    try {
      const graph = await this.deps.download(bounds);
      const added = this.deps.merge(graph);
      this.remember(bounds);
      return added;
    } catch (error) {
      if (depth < MAX_SPLIT_DEPTH && isTooMuchData(error)) {
        let added = 0;
        for (const part of splitBounds(bounds)) added += await this.load(part, depth + 1);
        return added;
      }
      throw error;
    }
  }

  private remember(bounds: Bounds): void {
    this.loaded.push(bounds);
    if (this.loaded.length > MAX_REMEMBERED_AREAS) this.loaded.shift();
  }
}
