import L from 'leaflet';
import type { EditorState } from '../core/state';
import { addNode, addVertexToWay, deleteElement, insertNodeInWay, mergeNodes, mergeWays, moveNode, reverseWay, simplifyWay, splitWay, squareWay } from '../core/operations';
import { type Bounds, type ElementRef, type OsmId, type OsmNode, type OsmWay, elementKey } from '../core/types';
import { type Draft, type DraftPoint, canFinish, commitDraft, findContinuable, isDraftValid, isSameDraftPoint } from '../core/drawing';
import { type Hit, type HitOptions, type Midpoint, type Pt, hitTest, midpointsOf } from '../core/hit';
import { haversine } from '../core/geometry';
import { findImagery, imageryUsedLabel, tileUrl, type ImagerySource } from '../imagery/sources';
import { areaSquareMeters, lengthMeters, simplifyPolyline } from '../wasm/bridge';
import { buildLabels } from './labels';
import { VERTEX_ZOOM, classifyWay, zoomScale } from './style';
import { icons, idIcon } from './icons';
import { type MenuItem, showContextMenu } from './contextmenu';
import { toast } from './toast';

/** Names-only tiles from OSM data (© OpenStreetMap contributors, © CARTO). Never counted as imagery. */
const REFERENCE_LABELS_URL = 'https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png';
const REFERENCE_ATTRIBUTION = 'Place names © <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>';
const storedFlag = (key: string, fallback: boolean): boolean => {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'on';
  } catch {
    return fallback;
  }
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

const fmt = (point: Pt): string => `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Pixel radii for pointing at things. Generous on touch screens. */
const COARSE = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
const VERTEX_RADIUS = COARSE ? 16 : 10;
const EDGE_RADIUS = COARSE ? 12 : 7;
const CLOSE_RADIUS = COARSE ? 18 : 12;
const DRAG_THRESHOLD = 4;

export interface DrawInfo {
  tool: 'line' | 'area';
  count: number;
  lengthM: number;
  areaM2: number;
  canFinish: boolean;
  continuing: boolean;
  /** What a click at the pointer would do next. */
  next: 'add' | 'close' | 'finish' | 'connect' | 'join';
}

export interface EditAction {
  id: 'zoom' | 'continue' | 'split' | 'reverse' | 'merge' | 'copy' | 'delete' | 'square' | 'simplify';
  label: string;
  icon: string;
  key?: string;
  danger?: boolean;
  run: () => void;
}

export interface MapCallbacks {
  onMessage(message: string): void;
  onImageryUsed(source: ImagerySource): void;
  onElementCreated(ref: ElementRef): void;
  onDraw(info: DrawInfo | undefined): void;
}

interface Cursor {
  /** Raw pointer position inside the map container. */
  pt: Pt;
  /** Where a click would land after snapping. */
  at: Pt;
  lat: number;
  lon: number;
  hit?: Hit;
  closing?: 'first' | 'last';
}

type DragSession =
  | { kind: 'vertex'; id: OsmId; start: Pt; before?: undefined; moved: boolean }
  | { kind: 'midpoint'; mid: Midpoint; start: Pt; moved: boolean };

/** Leaflet map with an editable SVG overlay for OSM primitives. */
export class EditorMap {
  readonly map: L.Map;
  private overlay: SVGSVGElement;
  private layers!: Record<'areas' | 'halo' | 'casing' | 'lines' | 'arrows' | 'verts' | 'points' | 'labels' | 'issues' | 'hover' | 'draft', SVGGElement>;
  private baseLayer?: L.TileLayer;
  private referenceLayer?: L.TileLayer;
  private referenceLabels = storedFlag('quickedit.refLabels', true);
  private featureLabels = storedFlag('quickedit.featureLabels', true);
  private imageryId: string;
  private callbacks: MapCallbacks;

  /** Projected node positions for the current view, shared by rendering and hit testing. */
  private px = new Map<OsmId, Pt>();
  private pxDirty = true;
  private parentCount = new Map<OsmId, number>();
  private selectedWayNodes = new Set<OsmId>();
  private hoverWayNodes = new Set<OsmId>();
  private changed = new Set<string>();
  private dataVersion = 0;
  private changedVersion = -1;
  private frame = 0;
  private moveFrame = 0;
  private pendingMove?: L.LeafletMouseEvent;

  private draft?: Draft;
  private cursor?: Cursor;
  private hover?: { key: string; hit: Hit };
  private drag?: DragSession;
  private justDragged = false;

  constructor(
    container: string | HTMLElement,
    private state: EditorState,
    callbacks: MapCallbacks,
    initialView?: { lat: number; lon: number; zoom: number },
  ) {
    this.callbacks = callbacks;
    this.imageryId = localStorage.getItem('quickedit.imagery') ?? 'esri-world-imagery';
    // A shared link (#map=zoom/lat/lon) wins, then the last position, then the autosave snapshot.
    const view = this.hashView() ?? this.savedView() ?? initialView ?? { lat: 48.8566, lon: 2.3522, zoom: 16 };
    this.map = L.map(container, {
      center: [view.lat, view.lon],
      zoom: view.zoom,
      zoomControl: false,
      attributionControl: false,
      preferCanvas: false,
      worldCopyJump: true,
      maxZoom: 22,
      zoomSnap: 0.5,
      zoomDelta: 1,
      doubleClickZoom: true,
    });

    const mapContainer = this.map.getContainer();
    this.overlay = svgElement('svg', {
      class: 'qe-overlay',
      style: 'position:absolute;inset:0;width:100%;height:100%;z-index:450;pointer-events:none;',
    });
    const names = ['areas', 'halo', 'casing', 'lines', 'arrows', 'verts', 'points', 'labels', 'issues', 'hover', 'draft'] as const;
    this.layers = {} as EditorMap['layers'];
    for (const name of names) {
      const group = svgElement('g', { class: `l-${name}` });
      this.layers[name] = group;
      this.overlay.append(group);
    }
    mapContainer.appendChild(this.overlay);

    this.map.createPane('qe-reference');
    const referencePane = this.map.getPane('qe-reference');
    if (referencePane) {
      referencePane.style.zIndex = '440';
      referencePane.style.pointerEvents = 'none';
    }

    this.map.on('move zoom resize', () => {
      this.pxDirty = true;
      this.scheduleRender();
    });
    this.map.on('moveend zoomend', () => this.saveView());
    this.map.on('click', (event: L.LeafletMouseEvent) => this.handleClick(event));
    this.map.on('dblclick', (event: L.LeafletMouseEvent) => this.handleDoubleClick(event));
    this.map.on('contextmenu', (event: L.LeafletMouseEvent) => this.handleContextMenu(event));
    this.map.on('mousemove', (event: L.LeafletMouseEvent) => {
      this.pendingMove = event;
      if (this.moveFrame) return;
      this.moveFrame = window.requestAnimationFrame(() => {
        this.moveFrame = 0;
        if (this.pendingMove && !this.drag) this.handlePointerMove(this.pendingMove);
      });
    });
    this.map.on('mouseout', () => {
      this.cursor = undefined;
      this.setHover(undefined);
      this.renderDraft();
    });
    mapContainer.addEventListener('pointerdown', this.onPointerDown, true);
    window.addEventListener('hashchange', () => {
      const next = this.hashView();
      if (next) this.map.setView([next.lat, next.lon], next.zoom, { animate: false });
    });

    this.setImagery(this.imageryId);
    this.render();

    // Redraw whenever the data, selection or tool changes, coalesced to one repaint per frame.
    this.state.subscribe(() => {
      this.dataVersion++;
      this.pxDirty = true;
      if (this.draft && (this.state.tool !== this.draft.tool || !isDraftValid(this.state.graph, this.draft))) {
        this.draft = undefined;
        this.emitDraft();
      }
      if (this.state.tool === 'select') this.map.getContainer().classList.remove('qe-mode-draw');
      this.applyModeClasses();
      this.scheduleRender();
    });
    this.applyModeClasses();
  }

  /* ----------------------------------------------------------------------
     View persistence and shareable URL
     ---------------------------------------------------------------------- */

  private hashView(): { lat: number; lon: number; zoom: number } | undefined {
    const match = /map=(\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(window.location.hash);
    if (!match) return undefined;
    const [zoom, lat, lon] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon, zoom } : undefined;
  }

  private savedView(): { lat: number; lon: number; zoom: number } | undefined {
    try {
      const raw = localStorage.getItem('quickedit.view');
      return raw ? (JSON.parse(raw) as { lat: number; lon: number; zoom: number }) : undefined;
    } catch {
      return undefined;
    }
  }

  private saveView(): void {
    const center = this.map.getCenter();
    const zoom = this.map.getZoom();
    try {
      localStorage.setItem('quickedit.view', JSON.stringify({ lat: center.lat, lon: center.lng, zoom }));
    } catch {
      // Private mode: the view just will not persist.
    }
    const hash = `#map=${zoom.toFixed(2)}/${center.lat.toFixed(5)}/${center.lng.toFixed(5)}`;
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  }

  get view(): { lat: number; lon: number; zoom: number } {
    const center = this.map.getCenter();
    return { lat: center.lat, lon: center.lng, zoom: this.map.getZoom() };
  }

  get bounds(): Bounds {
    const bounds = this.map.getBounds();
    return {
      minLat: bounds.getSouth(),
      minLon: bounds.getWest(),
      maxLat: bounds.getNorth(),
      maxLon: bounds.getEast(),
    };
  }

    setImagery(id: string): void {
    this.imageryId = id;
    localStorage.setItem('quickedit.imagery', id);
    if (this.baseLayer) {
      this.map.removeLayer(this.baseLayer);
      this.baseLayer = undefined;
    }
    const source = findImagery(id);
    this.updateAttribution(source);

    if (source.url) {
      this.baseLayer = L.tileLayer('', {
        minZoom: source.minZoom,
        maxZoom: source.maxZoom,
        maxNativeZoom: source.maxNativeZoom,
        crossOrigin: true,
        keepBuffer: 3,
        updateWhenIdle: false,
      });
      this.baseLayer.getTileUrl = (coords: L.Coords): string =>
        tileUrl(source, { x: coords.x, y: coords.y, z: coords.z }, this.usesRetina(source));
      this.baseLayer.addTo(this.map);
      const label = imageryUsedLabel(source);
      if (label) this.callbacks.onImageryUsed(source);
    }
    this.updateReferenceLayer();
  }

  private updateAttribution(source: ImagerySource): void {
    const attribution = document.querySelector<HTMLElement>('#mapAttribution');
    if (!attribution) return;
    const base = source.attribution || '© OpenStreetMap contributors';
    attribution.innerHTML = this.referenceLayer ? `${base} · ${REFERENCE_ATTRIBUTION}` : base;
  }

  /** Town and street names drawn over aerial imagery, like iD, Rapid and JOSM. */
  private updateReferenceLayer(): void {
    const source = findImagery(this.imageryId);
    const wanted = this.referenceLabels && (source.category === 'Aerial' || source.category === 'Satellite');
    if (!wanted && this.referenceLayer) {
      this.map.removeLayer(this.referenceLayer);
      this.referenceLayer = undefined;
    } else if (wanted && !this.referenceLayer) {
      this.referenceLayer = L.tileLayer(REFERENCE_LABELS_URL, {
        pane: 'qe-reference',
        subdomains: 'abcd',
        maxZoom: 20,
        maxNativeZoom: 20,
        crossOrigin: true,
        updateWhenIdle: false,
      }).addTo(this.map);
    }
    this.updateAttribution(source);
  }

  get referenceLabelsEnabled(): boolean {
    return this.referenceLabels;
  }

  get featureLabelsEnabled(): boolean {
    return this.featureLabels;
  }

  setReferenceLabels(enabled: boolean): void {
    this.referenceLabels = enabled;
    localStorage.setItem('quickedit.refLabels', enabled ? 'on' : 'off');
    this.updateReferenceLayer();
  }

  setFeatureLabels(enabled: boolean): void {
    this.featureLabels = enabled;
    localStorage.setItem('quickedit.featureLabels', enabled ? 'on' : 'off');
    this.render();
  }

  private usesRetina(source: ImagerySource): boolean {
    return (window.devicePixelRatio ?? 1) > 1.5 && source.url.includes('{r}');
  }

  get currentImagery(): string {
    return this.imageryId;
  }


  /* ----------------------------------------------------------------------
     Modes, projection cache, visibility rules
     ---------------------------------------------------------------------- */

  private get tool(): string {
    return this.state.tool;
  }

  private isDrawing(): boolean {
    return this.tool === 'line' || this.tool === 'area';
  }

  /** True while the pointer places things (draw tools and the point tool). */
  private isPlacing(): boolean {
    return this.isDrawing() || this.tool === 'node';
  }

  get hasDraft(): boolean {
    return Boolean(this.draft);
  }

  private applyModeClasses(): void {
    const classes = this.map.getContainer().classList;
    classes.toggle('qe-mode-place', this.isPlacing());
    classes.toggle('qe-mode-select', !this.isPlacing());
    // Double-clicking finishes a drawing, so it must not also zoom the map.
    if (this.isPlacing()) this.map.doubleClickZoom.disable();
    else this.map.doubleClickZoom.enable();
  }

  private scheduleRender(): void {
    if (this.frame) return;
    this.frame = window.requestAnimationFrame(() => this.render());
  }

  private ensurePx(): void {
    if (!this.pxDirty) return;
    this.px.clear();
    for (const node of this.state.graph.ofType('node')) {
      const point = this.map.latLngToContainerPoint([node.lat, node.lon]);
      this.px.set(node.id, { x: point.x, y: point.y });
    }
    this.parentCount.clear();
    this.selectedWayNodes.clear();
    for (const way of this.state.graph.ofType('way')) {
      const selected = this.state.isSelected({ type: 'way', id: way.id });
      for (const id of new Set(way.nodes)) {
        this.parentCount.set(id, (this.parentCount.get(id) ?? 0) + 1);
        if (selected) this.selectedWayNodes.add(id);
      }
    }
    this.pxDirty = false;
  }

  private pointOf = (node: OsmNode): Pt | undefined => this.px.get(node.id);

  /** Vertices of ways stay hidden until they matter, like iD, so the map stays readable. */
  private isVertexVisible = (node: OsmNode): boolean => {
    const parents = this.parentCount.get(node.id) ?? 0;
    if (parents === 0) return true;
    if (this.state.isSelected({ type: 'node', id: node.id })) return true;
    if (this.selectedWayNodes.has(node.id) || this.hoverWayNodes.has(node.id)) return true;
    const zoom = this.map.getZoom();
    if (this.isPlacing()) return zoom >= VERTEX_ZOOM - 1;
    return zoom >= 16 && (parents > 1 || Object.keys(node.tags).length > 0);
  };

  private hitOptions(overrides: HitOptions = {}): HitOptions {
    return {
      vertexRadius: VERTEX_RADIUS,
      edgeRadius: EDGE_RADIUS,
      nodeFilter: this.isVertexVisible,
      ...overrides,
    };
  }

  private hitAt(point: Pt, overrides: HitOptions = {}): Hit | undefined {
    this.ensurePx();
    return hitTest(this.state.graph, this.pointOf, point, this.hitOptions(overrides));
  }

  /** Hit used when drawing or placing: any node or way outline can be snapped to. */
  private snapAt(point: Pt, overrides: HitOptions = {}): Hit | undefined {
    return this.hitAt(point, { nodeFilter: () => true, areas: false, ...overrides });
  }

  private latLngOfPoint(point: Pt): { lat: number; lon: number } {
    const latlng = this.map.containerPointToLatLng([point.x, point.y]);
    return { lat: latlng.lat, lon: latlng.lng };
  }

  /* ----------------------------------------------------------------------
     Pointer handling
     ---------------------------------------------------------------------- */

  private containerPoint(event: { clientX: number; clientY: number }): Pt {
    const rect = this.map.getContainer().getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private handlePointerMove(event: L.LeafletMouseEvent): void {
    const pt = { x: event.containerPoint.x, y: event.containerPoint.y };
    const alt = event.originalEvent.altKey;
    if (this.isPlacing()) {
      this.cursor = this.resolveCursor(pt, alt);
      this.setHover(undefined);
      this.renderDraft();
      this.emitDraft();
      return;
    }
    this.cursor = undefined;
    const mid = this.midpointAt(pt);
    this.setHover(mid ? undefined : this.hitAt(pt), Boolean(mid));
  }

  /** Work out where a click at `pt` would land: snapped target, close-the-shape and finish zones. */
  private resolveCursor(pt: Pt, alt: boolean): Cursor {
    this.ensurePx();
    const draft = this.draft;
    if (draft && draft.points.length >= 2) {
      const first = this.draftPosition(draft.points[0]);
      const last = this.draftPosition(draft.points[draft.points.length - 1]);
      if (draft.points.length >= 3 && first && dist(pt, first) <= CLOSE_RADIUS) {
        const ll = this.draftLatLon(draft.points[0]) ?? this.latLngOfPoint(first);
        return { pt, at: first, ...ll, closing: 'first' };
      }
      if (last && dist(pt, last) <= CLOSE_RADIUS) {
        const ll = this.draftLatLon(draft.points[draft.points.length - 1]) ?? this.latLngOfPoint(last);
        return { pt, at: last, ...ll, closing: 'last' };
      }
    }
    const hit = alt ? undefined : this.snapAt(pt);
    if (hit?.kind === 'vertex') return { pt, at: hit.pt, lat: hit.node.lat, lon: hit.node.lon, hit };
    if (hit?.kind === 'edge') return { pt, at: hit.pt, lat: hit.lat, lon: hit.lon, hit };
    return { pt, at: pt, ...this.latLngOfPoint(pt) };
  }

  private midpointAt(pt: Pt): Midpoint | undefined {
    if (this.tool !== 'select') return undefined;
    const selectedWays = this.state.selectedRefs.filter((ref) => ref.type === 'way');
    if (selectedWays.length !== 1) return undefined;
    const way = this.state.graph.way(selectedWays[0].id);
    if (!way) return undefined;
    this.ensurePx();
    let best: Midpoint | undefined;
    let bestDistance = VERTEX_RADIUS - 1;
    for (const mid of midpointsOf(this.state.graph, way, this.pointOf)) {
      const distance = dist(mid.pt, pt);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = mid;
      }
    }
    return best;
  }

  private handleClick(event: L.LeafletMouseEvent): void {
    if (this.justDragged) return;
    const pt = { x: event.containerPoint.x, y: event.containerPoint.y };
    const alt = event.originalEvent.altKey;

    if (this.tool === 'node') {
      this.placeNode(this.resolveCursor(pt, alt));
      return;
    }
    if (this.isDrawing()) {
      // The second click of a genuine double-click (on the last point) is handled by dblclick.
      // A fast click somewhere else is just the next point.
      if (event.originalEvent.detail > 1 && this.isOnLastDraftPoint(pt)) return;
      this.drawClick(this.resolveCursor(pt, alt));
      return;
    }

    const mid = this.midpointAt(pt);
    if (mid) {
      let id: OsmId | undefined;
      this.state.perform('Add vertex', (graph) => {
        id = addVertexToWay(graph, mid.way.id, mid.index, mid.lat, mid.lon);
      });
      if (id !== undefined) this.state.select([{ type: 'node', id }]);
      return;
    }

    const hit = this.hitAt(pt);
    if (!hit) {
      this.state.clearSelection();
      return;
    }
    const ref: ElementRef = hit.kind === 'vertex' ? { type: 'node', id: hit.node.id } : { type: 'way', id: hit.way.id };
    if (event.originalEvent.shiftKey) this.state.toggleSelection(ref);
    else this.state.select([ref]);
    this.callbacks.onMessage(`Selected ${ref.type} ${Math.abs(ref.id)}.`);
  }

  private handleDoubleClick(event: L.LeafletMouseEvent): void {
    if (this.isDrawing()) {
      L.DomEvent.stop(event);
      if (this.isOnLastDraftPoint({ x: event.containerPoint.x, y: event.containerPoint.y })) this.finishDrawing();
      return;
    }
    if (this.tool !== 'select') return;
    // Double-clicking a line adds a vertex there, like iD.
    const hit = this.hitAt({ x: event.containerPoint.x, y: event.containerPoint.y }, { areas: false });
    if (hit?.kind === 'edge') {
      L.DomEvent.stop(event);
      let id: OsmId | undefined;
      this.state.perform('Add vertex', (graph) => {
        id = addVertexToWay(graph, hit.way.id, hit.index, hit.lat, hit.lon);
      });
      if (id !== undefined) this.state.select([{ type: 'node', id }]);
    }
  }

  private isOnLastDraftPoint(pt: Pt): boolean {
    const last = this.draft?.points[this.draft.points.length - 1];
    const at = last && this.draftPosition(last);
    return Boolean(at) && dist(pt, at!) <= 9;
  }

  private handleContextMenu(event: L.LeafletMouseEvent): void {
    const pt = { x: event.containerPoint.x, y: event.containerPoint.y };
    if (this.isDrawing() && this.draft) {
      this.finishDrawing();
      return;
    }
    const items: MenuItem[] = [];
    const hit = this.hitAt(pt);
    if (hit) {
      const ref: ElementRef = hit.kind === 'vertex' ? { type: 'node', id: hit.node.id } : { type: 'way', id: hit.way.id };
      if (!this.state.isSelected(ref)) this.state.select([ref]);
      items.push(...this.availableActions().map((action, index): MenuItem => ({
        id: action.id,
        label: action.label,
        icon: action.icon,
        key: action.key,
        danger: action.danger,
        separator: action.id === 'delete' && index > 0,
        run: action.run,
      })));
    } else {
      const { lat, lng } = event.latlng;
      items.push(
        {
          id: 'add-point',
          label: 'Add a point here',
          icon: icons.point,
          run: () => this.placeNode({ pt, at: pt, lat, lon: lng }),
        },
        {
          id: 'copy-location',
          label: 'Copy coordinates',
          icon: idIcon('iD-sprite/operations/operation-copy.svg'),
          run: () => this.copyText(`${lat.toFixed(6)}, ${lng.toFixed(6)}`, 'Coordinates copied.'),
        },
        { id: 'zoom-in', label: 'Zoom in here', icon: icons.plus, run: () => this.map.setZoomAround(event.latlng, this.map.getZoom() + 2) },
      );
    }
    showContextMenu(event.originalEvent.clientX, event.originalEvent.clientY, items);
  }

  private copyText(text: string, message: string): void {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => toast(message))
      .catch(() => toast('Your browser blocked clipboard access.', { kind: 'error' }));
  }

  /* ----------------------------------------------------------------------
     Hover feedback
     ---------------------------------------------------------------------- */

  private setHover(hit: Hit | undefined, overMidpoint = false): void {
    const key = hit ? (hit.kind === 'vertex' ? `node/${hit.node.id}` : `way/${hit.way.id}`) : '';
    const container = this.map.getContainer();
    container.classList.toggle('qe-hover-pick', Boolean(hit) && !this.isPlacing());
    container.classList.toggle('qe-hover-handle', overMidpoint);
    if (key === (this.hover?.key ?? '')) return;
    const previousWay = this.hover && this.hover.hit.kind !== 'vertex' ? this.hover.hit.way.id : undefined;
    this.hover = hit ? { key, hit } : undefined;
    this.hoverWayNodes.clear();
    const nextWay = hit && hit.kind !== 'vertex' ? hit.way : undefined;
    if (nextWay) for (const id of nextWay.nodes) this.hoverWayNodes.add(id);
    if (previousWay !== nextWay?.id) this.renderVertices();
    this.renderHover();
  }

  /* ----------------------------------------------------------------------
     Placing points and drawing
     ---------------------------------------------------------------------- */

  private placeNode(cursor: Cursor): void {
    if (cursor.hit?.kind === 'vertex') {
      // Pointing at an existing node selects it instead of stacking a duplicate on top.
      this.state.setTool('select');
      this.state.select([{ type: 'node', id: cursor.hit.node.id }]);
      this.callbacks.onMessage('That spot already has a node, so it is selected.');
      return;
    }
    let id: OsmId = 0;
    const edge = cursor.hit?.kind === 'edge' ? cursor.hit : undefined;
    this.state.perform(edge ? 'Add vertex' : 'Add point', (graph) => {
      id = addNode(graph, cursor.lat, cursor.lon);
      if (edge) insertNodeInWay(graph, edge.way.id, id);
    });
    this.cursor = undefined;
    this.state.setTool('select');
    this.state.select([{ type: 'node', id }]);
    this.callbacks.onElementCreated({ type: 'node', id });
    this.callbacks.onMessage(edge ? 'Added a vertex on the line.' : 'Point added. Choose what it is on the left.');
  }

  private draftPosition(point: DraftPoint): Pt | undefined {
    this.ensurePx();
    if (point.kind === 'node') return this.px.get(point.id);
    const projected = this.map.latLngToContainerPoint([point.lat, point.lon]);
    return { x: projected.x, y: projected.y };
  }

  private draftLatLon(point: DraftPoint): { lat: number; lon: number } | undefined {
    if (point.kind !== 'node') return { lat: point.lat, lon: point.lon };
    const node = this.state.graph.node(point.id);
    return node ? { lat: node.lat, lon: node.lon } : undefined;
  }

  private drawClick(cursor: Cursor): void {
    let draft = this.draft;
    const tool = this.tool as 'line' | 'area';

    if (draft && cursor.closing === 'last') {
      this.finishDrawing();
      return;
    }
    if (draft && cursor.closing === 'first') {
      // Clicking the first point closes the shape and finishes it.
      if (tool === 'line') draft.closed = true;
      this.finishDrawing();
      return;
    }

    let point: DraftPoint;
    if (cursor.hit?.kind === 'vertex') point = { kind: 'node', id: cursor.hit.node.id };
    else if (cursor.hit?.kind === 'edge') point = { kind: 'edge', wayId: cursor.hit.way.id, lat: cursor.lat, lon: cursor.lon };
    else point = { kind: 'new', lat: cursor.lat, lon: cursor.lon };

    if (!draft) {
      draft = { tool, points: [] };
      if (tool === 'line' && point.kind === 'node') {
        const continuable = findContinuable(this.state.graph, point.id);
        if (continuable) {
          draft.continues = { wayId: continuable.way.id, atStart: continuable.atStart };
          this.callbacks.onMessage('Extending the line. Click to add points, then finish.');
        }
      }
      this.draft = draft;
    }
    const previous = draft.points[draft.points.length - 1];
    if (previous && isSameDraftPoint(previous, point)) return;
    draft.points.push(point);
    this.cursor = { ...cursor, hit: undefined };
    this.emitDraft();
    this.renderDraft();
  }

  finishDrawing(): void {
    const draft = this.draft;
    if (!draft) return;
    if (!canFinish(draft)) {
      this.callbacks.onMessage(
        draft.tool === 'area' ? 'An area needs at least three points. Keep clicking to add more.' : 'A line needs at least two points. Keep clicking to add more.',
      );
      return;
    }
    let id: OsmId | undefined;
    const label = draft.continues ? 'Extend line' : draft.tool === 'area' ? 'Add area' : 'Add line';
    this.state.perform(label, (graph) => {
      id = commitDraft(graph, draft);
    });
    this.draft = undefined;
    this.cursor = undefined;
    this.emitDraft();
    if (id === undefined) {
      this.renderDraft();
      return;
    }
    const created = !draft.continues;
    this.state.setTool('select');
    this.state.select([{ type: 'way', id }]);
    if (created) this.callbacks.onElementCreated({ type: 'way', id });
    this.callbacks.onMessage(
      draft.continues ? 'Line extended.' : draft.tool === 'area' ? 'Area added. Choose what it is on the left.' : 'Line added. Choose what it is on the left.',
    );
  }

  cancelDrawing(): void {
    if (!this.draft) return;
    // Draft vertices were never inserted into the graph, so cancel is a pure UI action.
    this.draft = undefined;
    this.emitDraft();
    this.renderDraft();
    this.callbacks.onMessage('Drawing cancelled.');
  }

  /** Remove the most recently placed point (Backspace / Z while drawing). */
  undoVertex(): boolean {
    const draft = this.draft;
    if (!draft) return false;
    draft.points.pop();
    // A continued line always keeps its anchor point.
    if (draft.points.length === 0 || (draft.continues && draft.points.length === 1)) this.draft = undefined;
    this.emitDraft();
    this.renderDraft();
    return true;
  }

  private emitDraft(): void {
    const draft = this.draft;
    if (!draft) {
      this.callbacks.onDraw(this.isDrawing() ? { tool: this.tool as 'line' | 'area', count: 0, lengthM: 0, areaM2: 0, canFinish: false, continuing: false, next: 'add' } : undefined);
      return;
    }
    const points = this.draftLatLons(draft);
    const withCursor = this.cursor && !this.cursor.closing ? [...points, { lat: this.cursor.lat, lon: this.cursor.lon }] : points;
    const nodes = withCursor.map((point) => ({ ...point }));
    const next: DrawInfo['next'] =
      this.cursor?.closing === 'first' ? 'close' : this.cursor?.closing === 'last' ? 'finish' : this.cursor?.hit?.kind === 'vertex' ? 'connect' : this.cursor?.hit?.kind === 'edge' ? 'join' : 'add';
    this.callbacks.onDraw({
      tool: draft.tool,
      count: draft.points.length,
      lengthM: nodes.length > 1 ? lengthMeters(nodes) : 0,
      areaM2: draft.tool === 'area' && nodes.length > 2 ? areaSquareMeters(nodes) : 0,
      canFinish: canFinish(draft),
      continuing: Boolean(draft.continues),
      next,
    });
  }

  private draftLatLons(draft: Draft): Array<{ lat: number; lon: number }> {
    return draft.points.map((point) => this.draftLatLon(point)).filter((point): point is { lat: number; lon: number } => Boolean(point));
  }

  /** Start extending the open line that ends at the selected vertex. */
  continueSelected(): boolean {
    const ref = this.state.selectedRefs.length === 1 ? this.state.selectedRefs[0] : undefined;
    if (ref?.type !== 'node') return false;
    const continuable = findContinuable(this.state.graph, ref.id);
    if (!continuable) {
      this.callbacks.onMessage('Select the end point of a line to continue it.');
      return false;
    }
    this.state.setTool('line');
    this.draft = { tool: 'line', points: [{ kind: 'node', id: ref.id }], continues: { wayId: continuable.way.id, atStart: continuable.atStart } };
    this.emitDraft();
    this.renderDraft();
    this.callbacks.onMessage('Extending the line. Click to add points, then finish.');
    return true;
  }

  /* ----------------------------------------------------------------------
     Edit actions on the current selection
     ---------------------------------------------------------------------- */

  private splitTargets(): { nodeId: OsmId; wayIds: OsmId[] } | undefined {
    const refs = this.state.selectedRefs;
    const nodes = refs.filter((ref) => ref.type === 'node');
    const ways = refs.filter((ref) => ref.type === 'way');
    if (nodes.length !== 1 || ways.length > 1 || nodes.length + ways.length !== refs.length) return undefined;
    const graph = this.state.graph;
    const nodeId = nodes[0].id;
    const interior = (way: OsmWay): boolean => {
      const index = way.nodes.indexOf(nodeId);
      return index > 0 && index < way.nodes.length - 1;
    };
    const candidates = ways.length ? [graph.way(ways[0].id)].filter((way): way is OsmWay => Boolean(way)) : graph.parentWays(nodeId);
    const wayIds = candidates.filter(interior).map((way) => way.id);
    return wayIds.length ? { nodeId, wayIds } : undefined;
  }

  private mergeCandidates(): [OsmId, OsmId] | undefined {
    const refs = this.state.selectedRefs;
    if (refs.length !== 2 || refs.some((ref) => ref.type !== 'way')) return undefined;
    const [a, b] = refs.map((ref) => this.state.graph.way(ref.id));
    if (!a || !b || this.state.graph.isClosed(a) || this.state.graph.isClosed(b)) return undefined;
    const ends = new Set([a.nodes[0], a.nodes.at(-1)]);
    return ends.has(b.nodes[0]) || ends.has(b.nodes.at(-1)!) ? [a.id, b.id] : undefined;
  }

  availableActions(): EditAction[] {
    const refs = this.state.selectedRefs;
    if (refs.length === 0) return [];
    const actions: EditAction[] = [];
    const single = refs.length === 1 ? refs[0] : undefined;
    actions.push({ id: 'zoom', label: 'Zoom to selection', icon: icons.zoomTo, run: () => this.zoomToSelection() });

    if (single?.type === 'node' && findContinuable(this.state.graph, single.id)) {
      actions.push({ id: 'continue', label: 'Continue this line', icon: idIcon('iD-sprite/operations/operation-continue.svg'), run: () => void this.continueSelected() });
    }
    if (this.splitTargets()) actions.push({ id: 'split', label: 'Split line here', icon: idIcon('iD-sprite/operations/operation-split.svg'), key: 'X', run: () => void this.splitSelected() });
    if (refs.some((ref) => ref.type === 'way') && refs.every((ref) => ref.type === 'way')) {
      actions.push({ id: 'reverse', label: 'Reverse direction', icon: idIcon('iD-sprite/operations/operation-reverse.svg'), key: 'R', run: () => void this.reverseSelected() });
    }
    if (this.mergeCandidates()) actions.push({ id: 'merge', label: 'Merge lines', icon: idIcon('iD-sprite/operations/operation-merge.svg'), key: 'M', run: () => void this.mergeSelected() });
    const simplifyTargets = refs.filter((ref) => {
      if (ref.type !== 'way') return false;
      const way = this.state.graph.way(ref.id);
      return Boolean(way && !this.state.graph.isClosed(way) && way.nodes.length > 2);
    });
    if (simplifyTargets.length) actions.push({
      id: 'simplify',
      label: simplifyTargets.length > 1 ? `Simplify ${simplifyTargets.length} lines` : 'Simplify line',
      icon: idIcon('iD-sprite/operations/operation-simplify.svg'),
      run: () => this.simplifySelected(),
    });
    const squareTargets = refs.filter((ref) => {
      if (ref.type !== 'way') return false;
      const way = this.state.graph.way(ref.id);
      return Boolean(way && this.state.graph.isClosed(way) && new Set(way.nodes.slice(0, -1)).size === 4);
    });
    if (squareTargets.length) actions.push({ id: 'square', label: squareTargets.length > 1 ? `Square ${squareTargets.length} building footprints` : 'Square corners', icon: idIcon('iD-sprite/operations/operation-orthogonalize.svg'), key: 'Q', run: () => this.squareSelected() });
    if (single?.type === 'node') {
      const node = this.state.graph.node(single.id);
      if (node) actions.push({ id: 'copy', label: 'Copy coordinates', icon: icons.copy, run: () => this.copyText(`${node.lat.toFixed(6)}, ${node.lon.toFixed(6)}`, 'Coordinates copied.') });
    }
    actions.push({ id: 'delete', label: refs.length > 1 ? `Delete ${refs.length} features` : 'Delete', icon: idIcon('iD-sprite/operations/operation-delete.svg'), key: '⌫', danger: true, run: () => this.deleteSelection() });
    return actions;
  }

  zoomToSelection(): void {
    const points: Array<[number, number]> = [];
    for (const ref of this.state.selectedRefs) {
      const element = this.state.graph.get(ref.type, ref.id);
      if (element?.type === 'node') points.push([element.lat, element.lon]);
      else if (element?.type === 'way') for (const node of this.state.graph.wayNodes(element)) points.push([node.lat, node.lon]);
    }
    if (points.length === 1) this.map.setView(points[0], Math.max(this.map.getZoom(), 19));
    else if (points.length > 1) this.map.fitBounds(points, { padding: [80, 80], maxZoom: 20 });
  }

  deleteSelection(): void {
    const refs = this.state.selectedRefs;
    if (refs.length === 0) {
      this.callbacks.onMessage('Select something to delete first.');
      return;
    }
    const label = refs.length === 1 ? `Delete ${refs[0].type}` : `Delete ${refs.length} features`;
    this.state.perform(label, (graph) => {
      for (const ref of refs) deleteElement(graph, ref);
    });
    this.state.clearSelection();
    toast(refs.length === 1 ? `Deleted ${refs[0].type}.` : `Deleted ${refs.length} features.`, {
      action: { label: 'Undo', run: () => this.state.undo() },
    });
  }

  splitSelected(): boolean {
    const target = this.splitTargets();
    if (!target) {
      this.callbacks.onMessage('Select a vertex in the middle of a line to split it there.');
      return false;
    }
    let count = 0;
    this.state.perform('Split line', (graph) => {
      for (const wayId of target.wayIds) if (splitWay(graph, wayId, target.nodeId)) count++;
    });
    this.state.select([{ type: 'node', id: target.nodeId }]);
    this.callbacks.onMessage(count > 1 ? `Split ${count} lines at this vertex.` : 'Line split into two parts.');
    return count > 0;
  }

  squareSelected(): boolean {
    const refs = this.state.selectedRefs.filter((ref) => ref.type === 'way');
    let count = 0;
    this.state.perform('Square building corners', (graph) => {
      for (const ref of refs) if (squareWay(graph, ref.id)) count++;
    });
    if (count) this.callbacks.onMessage(count === 1 ? 'Squared the area corners.' : `Squared ${count} area footprints.`);
    return count > 0;
  }

  simplifySelected(toleranceMeters = 2): boolean {
    const refs = this.state.selectedRefs.filter((ref) => ref.type === 'way');
    let count = 0;
    this.state.perform('Simplify line geometry', (graph) => {
      for (const ref of refs) {
        const way = graph.way(ref.id);
        if (!way || graph.isClosed(way)) continue;
        const points = way.nodes.map((id) => graph.node(id)).filter((node): node is OsmNode => Boolean(node));
        if (points.length !== way.nodes.length) continue;
        if (simplifyWay(graph, ref.id, simplifyPolyline(points, toleranceMeters))) count++;
      }
    });
    this.callbacks.onMessage(count ? (count === 1 ? 'Simplified the line while keeping shared nodes.' : `Simplified ${count} lines while keeping shared nodes.`) : 'No vertices could be safely removed at this tolerance.');
    return count > 0;
  }

  reverseSelected(): boolean {
    const refs = this.state.selectedRefs.filter((ref) => ref.type === 'way');
    if (refs.length === 0) return false;
    this.state.perform('Reverse direction', (graph) => {
      for (const ref of refs) reverseWay(graph, ref.id);
    });
    this.callbacks.onMessage('Reversed the line direction.');
    return true;
  }

  mergeSelected(): boolean {
    const pair = this.mergeCandidates();
    if (!pair) {
      this.callbacks.onMessage('Select two open lines that meet at an end point to merge them.');
      return false;
    }
    let merged: OsmId | undefined;
    this.state.perform('Merge lines', (graph) => {
      merged = mergeWays(graph, pair[0], pair[1]);
    });
    if (merged !== undefined) this.state.select([{ type: 'way', id: merged }]);
    return merged !== undefined;
  }

  fitToData(): void {
    const bounds = this.state.graph.bounds();
    if (!bounds) return;
    this.map.fitBounds(
      [
        [bounds.minLat, bounds.minLon],
        [bounds.maxLat, bounds.maxLon],
      ],
      { padding: [40, 40], maxZoom: 19 },
    );
  }

  /* ----------------------------------------------------------------------
     Dragging vertices and midpoints
     ---------------------------------------------------------------------- */

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || this.tool !== 'select' || !event.isPrimary) return;
    const pt = this.containerPoint(event);
    const mid = this.midpointAt(pt);
    let session: DragSession | undefined;
    if (mid) {
      session = { kind: 'midpoint', mid, start: pt, moved: false };
    } else {
      const hit = this.hitAt(pt, { edges: false, areas: false });
      if (hit?.kind === 'vertex') session = { kind: 'vertex', id: hit.node.id, start: pt, moved: false };
    }
    if (!session) return;
    this.drag = session;
    // Stop Leaflet from panning the map while a vertex is being dragged.
    this.map.dragging.disable();
    window.addEventListener('pointermove', this.onPointerDrag);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
  };

  private dragBefore?: ReturnType<EditorState['graph']['clone']>;
  private dragNodeId?: OsmId;
  private dragSnap?: Hit;

  private onPointerDrag = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag) return;
    const pt = this.containerPoint(event);
    if (!drag.moved) {
      if (dist(pt, drag.start) < DRAG_THRESHOLD) return;
      drag.moved = true;
      this.dragBefore = this.state.graph.clone();
      if (drag.kind === 'midpoint') {
        // A midpoint becomes a real vertex as soon as it starts moving.
        this.dragNodeId = addVertexToWay(this.state.graph, drag.mid.way.id, drag.mid.index, drag.mid.lat, drag.mid.lon);
      } else {
        this.dragNodeId = drag.id;
      }
      this.map.getContainer().classList.add('qe-dragging');
      this.setHover(undefined);
    }
    const id = this.dragNodeId;
    if (id === undefined) return;
    this.pxDirty = true;
    const dragged = this.state.graph.node(id);
    const own = new Set(this.state.graph.parentWays(id).map((way) => way.id));
    const snap = event.altKey ? undefined : this.snapAt(pt, { excludeNodes: new Set([id]), excludeWays: own });
    this.dragSnap = snap;
    const target = snap?.kind === 'vertex' ? { lat: snap.node.lat, lon: snap.node.lon } : snap?.kind === 'edge' ? { lat: snap.lat, lon: snap.lon } : this.latLngOfPoint(pt);
    if (dragged) moveNode(this.state.graph, id, target.lat, target.lon);
    this.cursor = snap ? { pt, at: snap.kind === 'vertex' ? snap.pt : snap.kind === 'edge' ? snap.pt : pt, ...target, hit: snap } : undefined;
    this.scheduleRender();
    this.renderDraft();
  };

  private onPointerUp = (): void => {
    window.removeEventListener('pointermove', this.onPointerDrag);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    const drag = this.drag;
    this.drag = undefined;
    this.map.dragging.enable();
    this.map.getContainer().classList.remove('qe-dragging');
    const id = this.dragNodeId;
    const before = this.dragBefore;
    const snap = this.dragSnap;
    this.dragNodeId = undefined;
    this.dragBefore = undefined;
    this.dragSnap = undefined;
    this.cursor = undefined;
    if (!drag?.moved || id === undefined || !before) return;

    // Swallow the click that follows the mouseup of a drag.
    this.justDragged = true;
    window.setTimeout(() => (this.justDragged = false), 40);

    const dragged = this.state.graph.node(id);
    if (!dragged) return;
    const finalLat = dragged.lat;
    const finalLon = dragged.lon;
    // Replay the drag as one clean, undoable step from the pre-drag graph.
    this.state.graph = before;
    let survivor: OsmId = id;
    // The label must be known up front because perform() records it before running the edit.
    const label = drag.kind === 'midpoint' ? 'Add vertex' : snap?.kind === 'vertex' ? 'Connect nodes' : snap?.kind === 'edge' ? 'Connect to line' : 'Move node';
    this.state.perform(label, (graph) => {
      if (drag.kind === 'midpoint') {
        const created = addVertexToWay(graph, drag.mid.way.id, drag.mid.index, finalLat, finalLon);
        if (created === undefined) return;
        survivor = created;
      } else {
        moveNode(graph, id, finalLat, finalLon);
      }
      if (snap?.kind === 'vertex') {
        const merged = mergeNodes(graph, snap.node.id, survivor);
        if (merged !== undefined) survivor = merged;
        // Tags conflict or a way would collapse: leave the node where it was dropped.
        else this.callbacks.onMessage('Those nodes could not be joined, so the node was only moved.');
      } else if (snap?.kind === 'edge') {
        insertNodeInWay(graph, snap.way.id, survivor);
      }
    });
    this.state.select([{ type: 'node', id: survivor }]);
    this.pxDirty = true;
    this.scheduleRender();
  };

  /* ----------------------------------------------------------------------
     Rendering
     ---------------------------------------------------------------------- */

  private inView(points: Pt[], width: number, height: number, margin = 60): boolean {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of points) {
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
    return maxX >= -margin && maxY >= -margin && minX <= width + margin && minY <= height + margin;
  }

  /** Redraw the OSM SVG overlay from the current graph. */
  render(): void {
    this.frame = 0;
    const rect = this.map.getContainer().getBoundingClientRect();
    this.overlay.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
    this.pxDirty = true;
    this.ensurePx();
    if (this.changedVersion !== this.dataVersion) {
      this.changed = this.state.history.changedRefs(this.state.graph);
      this.changedVersion = this.dataVersion;
    }
    for (const name of ['areas', 'halo', 'casing', 'lines', 'arrows', 'points', 'labels', 'issues'] as const) this.layers[name].replaceChildren();

    const graph = this.state.graph;
    const zoom = this.map.getZoom();
    const scale = zoomScale(zoom);

    interface Drawn {
      way: OsmWay;
      points: Pt[];
      layer: number;
      id: OsmId;
    }
    const drawn: Drawn[] = [];
    for (const way of graph.ofType('way')) {
      const points: Pt[] = [];
      for (const id of way.nodes) {
        const point = this.px.get(id);
        if (point) points.push(point);
      }
      if (points.length < 2 || !this.inView(points, rect.width, rect.height)) continue;
      drawn.push({ way, points, layer: classifyWay(way.tags, graph.isClosed(way)).layer, id: way.id });
    }
    drawn.sort((a, b) => a.layer - b.layer || b.id - a.id);

    for (const { way, points } of drawn) {
      const closed = graph.isClosed(way);
      const style = classifyWay(way.tags, closed);
      const asArea = closed && style.areaLike;
      const text = points.map(fmt).join(' ');
      const selected = this.state.isSelected({ type: 'way', id: way.id });
      const edited = this.changed.has(elementKey('way', way.id));
      const width = style.width * scale;

      if (asArea) {
        this.layers.areas.append(svgElement('polygon', { points: text, class: `qe-area k-${style.kind}` }));
      } else {
        if (style.casing) {
          this.layers.casing.append(svgElement('polyline', { points: text, class: `qe-casing k-${style.kind}`, 'stroke-width': (width + 2.2 * Math.max(scale, 0.7)).toFixed(2) }));
        }
        this.layers.lines.append(svgElement('polyline', { points: text, class: `qe-line k-${style.kind}`, 'stroke-width': width.toFixed(2) }));
        const oneway = way.tags.oneway;
        if (oneway && ['yes', '-1', '1', 'true', 'reverse'].includes(oneway) && zoom >= 16) this.drawOnewayArrows(points, oneway === '-1' || oneway === 'reverse');
      }

      if (selected || edited) {
        const haloWidth = asArea ? 7 : width + (selected ? 10 : 4);
        const halo = asArea
          ? svgElement('polygon', { points: text, class: `qe-halo ${selected ? 'selected' : 'edited'}`, 'stroke-width': haloWidth })
          : svgElement('polyline', { points: text, class: `qe-halo ${selected ? 'selected' : 'edited'}`, 'stroke-width': haloWidth.toFixed(2) });
        this.layers.halo.append(halo);
      }
    }

    this.renderVertices();
    this.renderPoints(rect, zoom);
    if (this.featureLabels) this.renderLabels(rect);
    this.renderMidpoints();
    this.renderIssues();
    this.renderHover();
    this.renderDraft();
  }

  private drawOnewayArrows(points: Pt[], reversed: boolean): void {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const length = dist(a, b);
      if (length < 44) continue;
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + (reversed ? 180 : 0);
      const count = Math.max(1, Math.floor(length / 110));
      for (let k = 1; k <= count; k++) {
        const t = k / (count + 1);
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        this.layers.arrows.append(svgElement('path', { d: 'M-3.5 -3.2 L3.5 0 L-3.5 3.2 Z', class: 'qe-arrow', transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${angle.toFixed(1)})` }));
      }
    }
  }

  /** Vertices of ways: only the ones that matter right now. */
  private renderVertices(): void {
    const group = this.layers.verts;
    group.replaceChildren();
    this.ensurePx();
    const rect = this.map.getContainer().getBoundingClientRect();
    const scale = Math.min(1.25, Math.max(0.85, zoomScale(this.map.getZoom())));
    for (const node of this.state.graph.ofType('node')) {
      if ((this.parentCount.get(node.id) ?? 0) === 0) continue;
      const point = this.px.get(node.id);
      if (!point || point.x < -20 || point.y < -20 || point.x > rect.width + 20 || point.y > rect.height + 20) continue;
      if (!this.isVertexVisible(node)) continue;
      const selected = this.state.isSelected({ type: 'node', id: node.id });
      const hovered = this.hover?.key === `node/${node.id}`;
      const shared = (this.parentCount.get(node.id) ?? 0) > 1;
      const tagged = Object.keys(node.tags).length > 0;
      const classes = ['qe-vertex', selected ? 'selected' : '', hovered ? 'hover' : '', shared ? 'shared' : '', tagged ? 'tagged' : '', this.changed.has(elementKey('node', node.id)) ? 'edited' : ''].filter(Boolean).join(' ');
      const radius = (selected ? 6.5 : hovered ? 6 : shared ? 5 : 4.2) * scale;
      group.append(svgElement('circle', { cx: point.x.toFixed(1), cy: point.y.toFixed(1), r: radius.toFixed(1), class: classes }));
      if (tagged) group.append(svgElement('circle', { cx: point.x.toFixed(1), cy: point.y.toFixed(1), r: (radius * 0.38).toFixed(1), class: 'qe-vertex-dot' }));
    }
  }

  /** Standalone nodes drawn as map pins. */
  private renderPoints(rect: DOMRect, _zoom: number): void {
    const group = this.layers.points;
    for (const node of this.state.graph.ofType('node')) {
      if ((this.parentCount.get(node.id) ?? 0) > 0) continue;
      const point = this.px.get(node.id);
      if (!point || point.x < -30 || point.y < -40 || point.x > rect.width + 30 || point.y > rect.height + 30) continue;
      const selected = this.state.isSelected({ type: 'node', id: node.id });
      const hovered = this.hover?.key === `node/${node.id}`;
      const tagged = Object.keys(node.tags).length > 0;
      const scale = selected ? 1.18 : hovered ? 1.1 : 1;
      const classes = ['qe-pin', selected ? 'selected' : '', hovered ? 'hover' : '', tagged ? 'tagged' : 'untagged', this.changed.has(elementKey('node', node.id)) ? 'edited' : ''].filter(Boolean).join(' ');
      const pin = svgElement('g', { class: classes, transform: `translate(${point.x.toFixed(1)} ${point.y.toFixed(1)}) scale(${scale})` });
      pin.append(
        svgElement('path', { d: 'M0 0 C-2.5 -6.5 -9.5 -9.5 -9.5 -17 A9.5 9.5 0 1 1 9.5 -17 C9.5 -9.5 2.5 -6.5 0 0 Z', class: 'qe-pin-body' }),
        svgElement('circle', { cx: 0, cy: -17, r: 3.6, class: 'qe-pin-dot' }),
      );
      group.append(pin);
    }
  }

  /** "Add a vertex here" handles on the selected line. */
  private renderMidpoints(): void {
    const mids = this.currentMidpoints();
    for (const mid of mids) {
      const handle = svgElement('g', { class: 'qe-midpoint', transform: `translate(${mid.pt.x.toFixed(1)} ${mid.pt.y.toFixed(1)})` });
      handle.append(svgElement('circle', { r: 6.5, class: 'qe-midpoint-bg' }), svgElement('path', { d: 'M-3 0H3M0 -3V3', class: 'qe-midpoint-plus' }));
      this.layers.verts.append(handle);
    }
  }

  private currentMidpoints(): Midpoint[] {
    if (this.tool !== 'select') return [];
    const selectedWays = this.state.selectedRefs.filter((ref) => ref.type === 'way');
    if (selectedWays.length !== 1) return [];
    const way = this.state.graph.way(selectedWays[0].id);
    return way ? midpointsOf(this.state.graph, way, this.pointOf) : [];
  }

  private renderHover(): void {
    const group = this.layers.hover;
    group.replaceChildren();
    const hit = this.hover?.hit;
    if (!hit || hit.kind === 'vertex') return;
    this.ensurePx();
    const points = hit.way.nodes.map((id) => this.px.get(id)).filter((point): point is Pt => Boolean(point));
    if (points.length < 2) return;
    const style = classifyWay(hit.way.tags, this.state.graph.isClosed(hit.way));
    const closed = this.state.graph.isClosed(hit.way) && style.areaLike;
    const width = closed ? 6 : style.width * zoomScale(this.map.getZoom()) + 8;
    group.append(svgElement(closed ? 'polygon' : 'polyline', { points: points.map(fmt).join(' '), class: 'qe-halo hover', 'stroke-width': width.toFixed(1) }));
  }

  private renderIssues(): void {
    for (const issue of this.state.issues) {
      const ref = issue.refs[0];
      if (!ref) continue;
      let point: Pt | undefined;
      if (ref.type === 'node') point = this.px.get(ref.id);
      else if (ref.type === 'way') {
        const way = this.state.graph.way(ref.id);
        const first = way && this.px.get(way.nodes[Math.floor(way.nodes.length / 2)]);
        point = first;
      }
      if (!point) continue;
      const marker = svgElement('g', { class: `qe-issue ${issue.severity}`, transform: `translate(${point.x.toFixed(1)} ${(point.y - 14).toFixed(1)})` });
      marker.append(svgElement('circle', { r: 6.5 }), svgElement('path', { d: 'M0 -3.2V0.8M0 3h.01', class: 'qe-issue-mark' }));
      this.layers.issues.append(marker);
    }
  }

  /** Names for places, streets, areas and POIs, with a halo so they read on any imagery. */
  private renderLabels(rect: DOMRect): void {
    const labels = buildLabels(
      this.state.graph,
      (lat, lon) => {
        const point = this.map.latLngToContainerPoint([lat, lon]);
        return { x: point.x, y: point.y };
      },
      this.map.getZoom(),
      { width: rect.width, height: rect.height },
    );
    if (labels.length === 0) return;
    const group = svgElement('g', { class: 'qe-labels' });
    const defs = svgElement('defs');
    labels.forEach((label, index) => {
      const text = svgElement('text', { class: `qe-label ${label.cls}`, 'font-size': label.size });
      text.textContent = label.text;
      if (label.path) {
        const pathId = `qe-label-path-${index}`;
        defs.append(svgElement('path', { id: pathId, d: label.path }));
        const along = svgElement('textPath', { href: `#${pathId}`, startOffset: '50%', 'text-anchor': 'middle' });
        along.textContent = label.text;
        text.textContent = '';
        text.append(along);
      } else {
        text.setAttribute('x', label.x.toFixed(1));
        text.setAttribute('y', (label.y + label.size * 0.35).toFixed(1));
        text.setAttribute('text-anchor', 'middle');
      }
      group.append(text);
    });
    this.layers.labels.append(defs, group);
  }

  /** Draft geometry, snap indicator and live measurement. Cheap enough to run on every pointer move. */
  private renderDraft(): void {
    const group = this.layers.draft;
    group.replaceChildren();
    const cursor = this.cursor;
    const draft = this.draft;

    if (draft) {
      const points = draft.points.map((point) => this.draftPosition(point)).filter((point): point is Pt => Boolean(point));
      if (points.length > 0) {
        const isArea = draft.tool === 'area';
        const tip = cursor && !cursor.closing ? cursor.at : undefined;
        const outline = tip ? [...points, tip] : points;
        if (isArea && outline.length >= 3) group.append(svgElement('polygon', { points: outline.map(fmt).join(' '), class: 'qe-draft-fill' }));
        if (points.length > 1) group.append(svgElement('polyline', { points: points.map(fmt).join(' '), class: 'qe-draft-line' }));
        if (tip) group.append(svgElement('polyline', { points: [points[points.length - 1], tip].map(fmt).join(' '), class: 'qe-draft-rubber' }));
        if (tip && isArea && points.length >= 2) group.append(svgElement('polyline', { points: [tip, points[0]].map(fmt).join(' '), class: 'qe-draft-rubber closing' }));

        points.forEach((point, index) => {
          const isFirst = index === 0;
          const closable = isFirst && points.length >= 3;
          if (closable) group.append(svgElement('circle', { cx: point.x, cy: point.y, r: cursor?.closing === 'first' ? 12 : 9, class: `qe-draft-close${cursor?.closing === 'first' ? ' active' : ''}` }));
          group.append(svgElement('circle', { cx: point.x, cy: point.y, r: isFirst ? 5 : 4, class: `qe-draft-vertex${isFirst ? ' first' : ''}` }));
        });
        const last = points[points.length - 1];
        if (cursor?.closing === 'last' && points.length >= 2) group.append(svgElement('circle', { cx: last.x, cy: last.y, r: 11, class: 'qe-draft-close finish active' }));

        if (tip && cursor) {
          const from = this.draftLatLon(draft.points[draft.points.length - 1]);
          if (from) {
            const meters = haversine(from, { lat: cursor.lat, lon: cursor.lon });
            if (meters >= 1) {
              const label = svgElement('text', { x: (tip.x + 14).toFixed(1), y: (tip.y - 12).toFixed(1), class: 'qe-measure' });
              label.textContent = meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${Math.round(meters)} m`;
              group.append(label);
            }
          }
        }
      }
    }

    if (cursor && (this.isPlacing() || this.drag)) {
      if (cursor.hit?.kind === 'vertex') group.append(svgElement('circle', { cx: cursor.at.x, cy: cursor.at.y, r: 10, class: 'qe-snap vertex' }));
      else if (cursor.hit?.kind === 'edge') group.append(svgElement('circle', { cx: cursor.at.x, cy: cursor.at.y, r: 6, class: 'qe-snap edge' }));
      else if (!cursor.closing && !this.drag) group.append(svgElement('circle', { cx: cursor.at.x, cy: cursor.at.y, r: 4.5, class: 'qe-draft-cursor' }));
    }
  }

  remove(): void {
    this.map.getContainer().removeEventListener('pointerdown', this.onPointerDown, true);
    this.map.remove();
  }
}
