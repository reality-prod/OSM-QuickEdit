import L from 'leaflet';
import type { EditorState } from '../core/state';
import { addArea, addNode, addWay, deleteElement, moveNode, splitWay } from '../core/operations';
import { type Bounds, type ElementRef, type OsmId, elementKey } from '../core/types';
import { findImagery, imageryUsedLabel, tileUrl, type ImagerySource } from '../imagery/sources';
import { buildLabels } from './labels';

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

export interface MapCallbacks {
  onMessage(message: string): void;
  onImageryUsed(source: ImagerySource): void;
  onElementCreated(ref: ElementRef): void;
}

/** Leaflet map with an editable SVG overlay for OSM primitives. */
export class EditorMap {
  readonly map: L.Map;
  private overlay: SVGSVGElement;
  private baseLayer?: L.TileLayer;
  private referenceLayer?: L.TileLayer;
  private referenceLabels = storedFlag('quickedit.refLabels', true);
  private featureLabels = storedFlag('quickedit.featureLabels', true);
  private imageryId: string;
  /** In-progress vertices are view state, not graph entities until commit. */
  private draftNodes: L.LatLng[] = [];
  private draftCursor?: L.LatLng;
  private draftTool?: 'line' | 'area';
  private callbacks: MapCallbacks;

  constructor(
    container: string | HTMLElement,
    private state: EditorState,
    callbacks: MapCallbacks,
    initialView?: { lat: number; lon: number; zoom: number },
  ) {
    this.callbacks = callbacks;
    this.imageryId = localStorage.getItem('quickedit.imagery') ?? 'esri-world-imagery';
    // The dedicated view key is updated on every map move; the autosave snapshot
    // only changes after edits, so prefer the fresher map position when available.
    const view = this.savedView() ?? initialView ?? { lat: 48.8566, lon: 2.3522, zoom: 16 };
    this.map = L.map(container, {
      center: [view.lat, view.lon],
      zoom: view.zoom,
      zoomControl: true,
      attributionControl: false,
      preferCanvas: false,
      worldCopyJump: true,
    });

    const mapContainer = this.map.getContainer();
    this.overlay = svgElement('svg', {
      class: 'qe-overlay',
      style: 'position:absolute;inset:0;width:100%;height:100%;z-index:450;pointer-events:none;',
    });
    mapContainer.appendChild(this.overlay);

    this.map.createPane('qe-reference');
    const referencePane = this.map.getPane('qe-reference');
    if (referencePane) {
      referencePane.style.zIndex = '440';
      referencePane.style.pointerEvents = 'none';
    }

    this.map.on('move zoom resize', () => this.render());
    this.map.on('moveend zoomend', () => this.saveView());
    this.map.on('click', (event: L.LeafletMouseEvent) => this.handleMapClick(event));
    this.map.on('mousemove', (event: L.LeafletMouseEvent) => {
      if (!this.isDrawing() || this.draftNodes.length === 0) return;
      this.draftCursor = event.latlng;
      this.render();
    });
    this.map.on('mouseout', () => {
      if (!this.draftCursor) return;
      this.draftCursor = undefined;
      this.render();
    });
    this.map.on('dblclick', (event: L.LeafletMouseEvent) => {
      if (this.isDrawing()) {
        L.DomEvent.stop(event);
        this.finishDrawing();
      }
    });
    this.setImagery(this.imageryId);
    this.render();

    // Redraw whenever the data, selection or tool changes (downloads, undo, tag edits…),
    // coalesced to one repaint per animation frame.
    let frame = 0;
    this.state.subscribe(() => {
      if (this.draftTool && this.state.tool !== this.draftTool) {
        this.draftNodes = [];
        this.draftCursor = undefined;
        this.draftTool = undefined;
      }
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        this.render();
      });
    });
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
    localStorage.setItem(
      'quickedit.view',
      JSON.stringify({ lat: center.lat, lon: center.lng, zoom: this.map.getZoom() }),
    );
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

  private isDrawing(): boolean {
    return this.state.tool === 'line' || this.state.tool === 'area';
  }

  private handleMapClick(event: L.LeafletMouseEvent): void {
    const lat = event.latlng.lat;
    const lon = event.latlng.lng;
    if (this.state.tool === 'node') {
      let id: OsmId = 0;
      this.state.perform('Add node', (graph) => {
        id = addNode(graph, lat, lon);
      });
      this.state.select([{ type: 'node', id }]);
      this.callbacks.onElementCreated({ type: 'node', id });
      this.callbacks.onMessage('Added a node — choose a preset or add tags on the right.');
      return;
    }
    if (this.isDrawing()) {
      // Ignore the synthetic second click that precedes Leaflet's dblclick event.
      if (event.originalEvent.detail > 1) return;
      this.draftTool ??= this.state.tool;
      this.draftNodes.push(event.latlng);
      this.callbacks.onMessage(
        this.state.tool === 'area'
          ? `Area: ${this.draftNodes.length} nodes. Enter or double-click to finish.`
          : `Line: ${this.draftNodes.length} nodes. Enter or double-click to finish.`,
      );
      this.render();
      return;
    }
    if (this.state.tool === 'delete') {
      const target = this.hitTest(event.containerPoint.x, event.containerPoint.y);
      if (target) {
        this.state.perform('Delete element', (graph) => {
          deleteElement(graph, target);
        });
        this.state.clearSelection();
        this.callbacks.onMessage('Deleted element and cleaned up references.');
      }
      return;
    }
    this.state.clearSelection();
  }

  /** Find the closest node or way within a small pixel radius. */
  private hitTest(x: number, y: number): ElementRef | undefined {
    let best: ElementRef | undefined;
    let bestDistance = 12;
    for (const node of this.state.graph.ofType('node')) {
      const point = this.map.latLngToContainerPoint([node.lat, node.lon]);
      const distance = Math.hypot(point.x - x, point.y - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { type: 'node', id: node.id };
      }
    }
    if (best) return best;

    bestDistance = 8;
    for (const way of this.state.graph.ofType('way')) {
      const points = this.state.graph
        .wayNodes(way)
        .map((node) => this.map.latLngToContainerPoint([node.lat, node.lon]));
      for (let i = 1; i < points.length; i++) {
        const distance = segmentDistance({ x, y }, points[i - 1], points[i]);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = { type: 'way', id: way.id };
        }
      }
    }
    return best;
  }

  private handleElementClick(ref: ElementRef, event: MouseEvent): void {
    L.DomEvent.stopPropagation(event);
    if (this.state.tool === 'delete') {
      this.state.perform('Delete element', (graph) => {
        deleteElement(graph, ref);
      });
      this.state.clearSelection();
      return;
    }
    if (this.isDrawing()) return;
    this.state.select([ref]);
    this.callbacks.onMessage(`Selected ${ref.type} #${Math.abs(ref.id)}`);
  }

  finishDrawing(): void {
    if (this.draftNodes.length === 0) return;
    const isArea = this.state.tool === 'area';
    const minimum = isArea ? 3 : 2;
    if (this.draftNodes.length < minimum) {
      this.callbacks.onMessage(isArea ? 'An area needs at least three vertices. Keep drawing to add more.' : 'A line needs at least two vertices. Keep drawing to add more.');
      return;
    }
    const vertices = [...this.draftNodes];
    let id: OsmId = 0;
    this.state.perform(isArea ? 'Add area' : 'Add line', (graph) => {
      const nodes = vertices.map((point) => addNode(graph, point.lat, point.lng));
      id = isArea ? addArea(graph, nodes, { building: 'yes' }) : addWay(graph, nodes, { highway: 'residential' });
    });
    this.draftNodes = [];
    this.draftCursor = undefined;
    this.draftTool = undefined;
    this.state.select([{ type: 'way', id }]);
    this.callbacks.onElementCreated({ type: 'way', id });
    this.callbacks.onMessage(isArea ? 'Area added. Check its tags on the right.' : 'Line added. Check its tags on the right.');
  }

  cancelDrawing(): void {
    if (!this.isDrawing()) {
      this.state.clearSelection();
      return;
    }
    // Draft vertices were never inserted into the graph, so cancel is a pure UI action.
    this.draftNodes = [];
    this.draftCursor = undefined;
    this.draftTool = undefined;
    this.render();
  }

  splitSelected(): boolean {
    const refs = this.state.selectedRefs;
    const node = refs.find((ref) => ref.type === 'node');
    const way = refs.find((ref) => ref.type === 'way');
    if (!node || !way) {
      this.callbacks.onMessage('Select a node and a way to split the way at that node.');
      return false;
    }
    let split = false;
    this.state.perform('Split way', (graph) => {
      split = Boolean(splitWay(graph, way.id, node.id));
    });
    this.callbacks.onMessage(split ? 'Way split into two parts.' : 'That node is not in the middle of the selected way.');
    return split;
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

  /** Redraw the OSM SVG overlay from the current graph. */
  render(): void {
    const rect = this.map.getContainer().getBoundingClientRect();
    this.overlay.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
    this.overlay.replaceChildren();
    const changed = this.state.history.changedRefs(this.state.graph);
    const draftSet = new Set(this.draftNodes);

    for (const way of this.state.graph.ofType('way')) {
      const nodes = this.state.graph.wayNodes(way);
      if (nodes.length < 2) continue;
      const points = nodes.map((node) => this.map.latLngToContainerPoint([node.lat, node.lon]));
      const closed = this.state.graph.isClosed(way);
      const classes = [
        'qe-way',
        closed ? 'area' : '',
        way.tags.highway ? 'highway' : '',
        way.tags.waterway ? 'waterway' : '',
        way.tags.building ? 'building' : '',
        this.state.isSelected({ type: 'way', id: way.id }) ? 'selected' : '',
        changed.has(elementKey('way', way.id)) ? 'changed' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const pointsText = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
      const shape = closed ? svgElement('polygon', { points: pointsText, class: classes }) : svgElement('polyline', { points: pointsText, class: classes });
      const hit = svgElement('polyline', { points: pointsText, class: 'qe-way-hit' });
      for (const element of [shape, hit]) {
        element.addEventListener('click', (event) => this.handleElementClick({ type: 'way', id: way.id }, event));
      }
      this.overlay.append(shape, hit);
    }

    for (const node of this.state.graph.ofType('node')) {
      if (draftSet.has(node.id)) continue;
      const point = this.map.latLngToContainerPoint([node.lat, node.lon]);
      if (point.x < -20 || point.y < -20 || point.x > rect.width + 20 || point.y > rect.height + 20) continue;
      const circle = svgElement('circle', {
        cx: point.x.toFixed(1),
        cy: point.y.toFixed(1),
        r: this.state.isSelected({ type: 'node', id: node.id }) ? 6 : 4.5,
        class:
          'qe-node' +
          (this.state.isSelected({ type: 'node', id: node.id }) ? ' selected' : '') +
          (changed.has(elementKey('node', node.id)) ? ' changed' : ''),
      });
      circle.addEventListener('click', (event) => this.handleElementClick({ type: 'node', id: node.id }, event));
      circle.addEventListener('mousedown', (event) => this.startDrag(event, node.id));
      this.overlay.append(circle);
    }

    if (this.featureLabels) this.renderLabels(rect);

    if (this.draftNodes.length > 0) {
      const points = [...this.draftNodes];
      if (this.draftCursor) points.push(this.draftCursor);
      const containerPoints = points.map((point) => this.map.latLngToContainerPoint(point));
      const pointsText = containerPoints.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
      const isArea = this.state.tool === 'area';
      const shape = svgElement(isArea ? 'polygon' : 'polyline', {
        points: pointsText,
        class: isArea ? 'qe-draft-line qe-draft-area' : 'qe-draft-line',
      });
      this.overlay.append(shape);
      for (const point of containerPoints.slice(0, this.draftNodes.length)) {
        this.overlay.append(svgElement('circle', { cx: point.x, cy: point.y, r: 4, class: 'qe-draft-vertex' }));
      }
      if (this.draftCursor) {
        const cursor = this.map.latLngToContainerPoint(this.draftCursor);
        this.overlay.append(svgElement('circle', { cx: cursor.x, cy: cursor.y, r: 4, class: 'qe-draft-cursor' }));
      }
    }

    for (const issue of this.state.issues.filter((issue) => issue.severity === 'error')) {
      const ref = issue.refs[0];
      if (!ref || ref.type !== 'node') continue;
      const node = this.state.graph.node(ref.id);
      if (!node) continue;
      const point = this.map.latLngToContainerPoint([node.lat, node.lon]);
      this.overlay.append(svgElement('circle', { cx: point.x, cy: point.y - 12, r: 4, class: 'qe-issue-marker' }));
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
        text.setAttribute('text-anchor', label.cls.startsWith('place') || label.cls === 'area' ? 'middle' : 'middle');
      }
      group.append(text);
    });
    this.overlay.append(defs, group);
  }

  private startDrag(event: MouseEvent, id: OsmId): void {
    if (this.state.tool !== 'select') return;
    L.DomEvent.stopPropagation(event);
    event.preventDefault();
    this.state.select([{ type: 'node', id }]);
    this.map.dragging.disable();
    const before = this.state.graph.clone();
    const start = { x: event.clientX, y: event.clientY };
    let moved = false;

    const onMove = (moveEvent: MouseEvent): void => {
      if (Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) > 2) moved = true;
      const rect = this.map.getContainer().getBoundingClientRect();
      const latlng = this.map.containerPointToLatLng([moveEvent.clientX - rect.left, moveEvent.clientY - rect.top]);
      moveNode(this.state.graph, id, latlng.lat, latlng.lng);
      this.render();
    };
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      this.map.dragging.enable();
      if (moved) {
        this.state.history.record(before, 'Move node');
        this.state.validate();
        this.state.notify('Moved node');
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  remove(): void {
    this.map.remove();
  }
}

function segmentDistance(
  point: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}
