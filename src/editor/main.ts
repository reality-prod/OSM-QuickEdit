import '../styles/editor.css';
import L from 'leaflet';
import type { LeafletMouseEvent } from 'leaflet';
import { OsmApiClient, OsmConflictError, type OsmUser } from '../api/client';
import { OAuth2, oauthErrorMessage } from '../api/oauth';
import { resolveRedirectUri } from '../config';
import { LiveData, MIN_LOAD_ZOOM, type LiveStatus } from './liveData';
import { Graph } from '../core/graph';
import { type EditorSnapshot, EditorState, type Tool } from '../core/state';
import { addRelationMember, setTag, setTags } from '../core/operations';
import { type Preset, applyPreset } from '../core/presets';
import { searchGraph } from '../core/search';
import { countBySeverity } from '../core/validation';
import { type ElementRef } from '../core/types';
import { applyDiffResult, serializeOsmDocument } from '../core/xml';
import { findImagery } from '../imagery/sources';
import { initCore } from '../wasm/bridge';
import { computeChanges } from '../wasm/bridge';
import { parseOsmXml } from '../wasm/bridge';
import { EditorMap, type DrawInfo } from '../ui/map';
import { icons } from '../ui/icons';
import { toast } from '../ui/toast';
import { Sidebar } from '../ui/panels';
import {
  showAccount,
  showAddMember,
  showAuth,
  showBatchTag,
  showConfirm,
  showConflict,
  showError,
  showHelp,
  showUpload,
  showUploadSuccess,
} from '../ui/modals';

const AUTOSAVE_KEY = 'quickedit.autosave';
const byId = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing editor element #${id}`);
  return element as T;
};

const statusMessage = byId('statusMessage');
const searchInput = byId<HTMLInputElement>('searchInput');
const searchCount = byId('searchCount');
const undoBtn = byId<HTMLButtonElement>('undoBtn');
const redoBtn = byId<HTMLButtonElement>('redoBtn');
const loginBtn = byId<HTMLButtonElement>('loginBtn');
const uploadBtn = byId<HTMLButtonElement>('uploadBtn');
const changeBadge = byId('changeBadge');
const statusCoords = byId('statusCoords');
const statusZoom = byId('statusZoom');
const statusObjects = byId('statusObjects');
const statusIssueCount = byId('statusIssueCount');
const statusAuth = byId('statusAuth');

const DEFAULT_STATUS = 'Ready';
let messageTimer = 0;
/** Status-bar feedback that fades back to the default after a few seconds. */
function message(text: string): void {
  statusMessage.textContent = text;
  window.clearTimeout(messageTimer);
  messageTimer = window.setTimeout(() => {
    statusMessage.textContent = DEFAULT_STATUS;
  }, 7000);
}

function loadState(): { state: EditorState; view?: EditorSnapshot['view'] } {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (raw) {
      const snapshot = JSON.parse(raw) as EditorSnapshot;
      if (snapshot.version === 1 && Array.isArray(snapshot.graph) && Array.isArray(snapshot.base)) {
        return { state: EditorState.restore(snapshot), view: snapshot.view };
      }
    }
  } catch (reason) {
    console.warn('Could not restore the local editing session', reason);
    localStorage.removeItem(AUTOSAVE_KEY);
  }
  return { state: new EditorState(new Graph()) };
}

const { state, view: savedView } = loadState();
state.validate();

const redirectUri = resolveRedirectUri(window.location.href);
const initialEndpoint = OAuth2.savedEndpoint();
let oauth = new OAuth2(OAuth2.builtInClientId(initialEndpoint), redirectUri, initialEndpoint);
let api = new OsmApiClient(oauth.config, () => oauth.accessToken);
const imageryUsed = new Set<string>();
let imageryBlacklist: RegExp[] = [];
let account: OsmUser | undefined;
let pendingPreset: Preset | undefined;

function geometryOf(ref: ElementRef): 'node' | 'way' | 'area' | 'relation' {
  if (ref.type === 'node') return 'node';
  if (ref.type === 'relation') return 'relation';
  const way = state.graph.way(ref.id);
  return way && state.graph.isClosed(way) ? 'area' : 'way';
}

function canApplyPreset(ref: ElementRef, preset: Preset): boolean {
  const element = state.graph.get(ref.type, ref.id);
  if (!element) return false;
  if (preset.geometry.includes(geometryOf(ref))) return true;
  return element.type === 'way' && preset.geometry.includes('area') && new Set(element.nodes).size >= 3;
}

function applyPresetTo(ref: ElementRef, preset: Preset): void {
  const element = state.graph.get(ref.type, ref.id);
  if (!element) return;
  state.perform(`Apply ${preset.label}`, (graph) => {
    const target = graph.get(ref.type, ref.id);
    if (!target) return;
    setTags(graph, ref, applyPreset(target.tags, preset));
    if (preset.geometry.includes('area') && target.type === 'way' && !graph.isClosed(target) && new Set(target.nodes).size >= 3) {
      target.nodes.push(target.nodes[0]);
    }
  });
  sidebar.setPanel('tags');
  message(`Applied ${preset.label}.`);
}

const map = new EditorMap(
  'map',
  state,
  {
    onMessage: message,
    onImageryUsed: (source) => imageryUsed.add(source.name),
    onDraw: (info) => updateDrawBar(info),
    onElementCreated: (ref) => {
      if (!pendingPreset) return;
      if (pendingPreset.geometry.includes(geometryOf(ref))) applyPresetTo(ref, pendingPreset);
      pendingPreset = undefined;
    },
  },
  savedView,
);

function zoomTo(refs: ElementRef[]): void {
  const points: Array<[number, number]> = [];
  for (const ref of refs) {
    const element = state.graph.get(ref.type, ref.id);
    if (!element) continue;
    if (element.type === 'node') points.push([element.lat, element.lon]);
    else if (element.type === 'way') {
      for (const node of state.graph.wayNodes(element)) points.push([node.lat, node.lon]);
    } else {
      for (const member of element.members) {
        const node = state.graph.node(member.ref);
        if (member.type === 'node' && node) points.push([node.lat, node.lon]);
      }
    }
  }
  if (points.length === 0) return;
  if (points.length === 1) map.map.setView(points[0], Math.max(map.map.getZoom(), 18));
  else map.map.fitBounds(points, { padding: [70, 70], maxZoom: 19 });
}

function downloadFile(name: string, content: string, mime = 'text/xml'): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadArea(): Promise<void> {
  try {
    const bounds = map.bounds;
    const downloaded = await api.downloadMap(bounds);
    const added = state.mergeServerData(downloaded);
    state.setBounds(bounds);
    liveData.reset();
    message(added > 0 ? `Downloaded ${added} OSM objects for this view.` : 'Everything in this view is already loaded.');
  } catch (reason) {
    showError('Download failed', (reason as Error).message || String(reason));
  }
}

function importXml(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.osm,.xml,text/xml';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const graph = parseOsmXml(await file.text());
      const added = state.mergeServerData(graph);
      message(`Imported ${added} new objects from ${file.name}.`);
      map.fitToData();
    } catch (reason) {
      showError('Import failed', (reason as Error).message || String(reason));
    }
  });
  input.click();
}

function discardChanges(): void {
  showConfirm('Discard all changes?', 'This returns your working copy to the last downloaded server state.', () => {
    state.acceptServerState(state.history.base);
    message('Discarded local changes.');
  });
}

function openSignIn(): void {
  showAuth(redirectUri, (endpoint, remember) => {
    oauth = new OAuth2(OAuth2.builtInClientId(endpoint), redirectUri, endpoint, remember);
    api = new OsmApiClient(oauth.config, () => oauth.accessToken);
    account = undefined;
    oauth.onChange(updateAuthUi);
    updateAuthUi();
  });
}

function updateAuthUi(): void {
  const signedIn = Boolean(oauth.accessToken);
  loginBtn.textContent = signedIn ? account?.displayName ?? 'Account' : 'Sign in';
  loginBtn.classList.toggle('secondary', !signedIn);
  statusAuth.textContent = signedIn ? `Signed in${account ? ` as ${account.displayName}` : ''}` : 'Not signed in';
  statusAuth.classList.toggle('online', signedIn);
  statusAuth.classList.toggle('offline', !signedIn);
  statusAuth.title = signedIn ? oauth.config.name : 'Sign in to upload changes';
  if (signedIn && !account) {
    api.getUser()
      .then((user) => {
        account = user;
        updateAuthUi();
      })
      .catch(() => {
        // A transient profile failure should not block editing.
      });
  }
  if (!signedIn) account = undefined;
}

async function uploadChanges(): Promise<void> {
  const changes = computeChanges(state.history.base, state.graph);
  if (changes.length === 0) {
    message('Nothing to upload yet — download data or draw something first.');
    return;
  }

  // Block only errors touching this upload; unrelated pre-existing map issues
  // should not prevent a mapper from submitting an otherwise valid edit.
  const changedKeys = new Set(changes.map((change) => `${change.element.type}/${change.element.id}`));
  const blockingIssues = state.issues.filter(
    (issue) =>
      issue.severity === 'error' &&
      issue.refs.some((ref) => changedKeys.has(`${ref.type}/${ref.id}`)),
  );
  if (blockingIssues.length) {
    const refs = blockingIssues.flatMap((issue) => issue.refs);
    state.select(refs);
    sidebar.setPanel('validation');
    showError(
      'Fix validation errors before upload',
      blockingIssues.map((issue) => `• ${issue.message}${issue.detail ? `\n  ${issue.detail}` : ''}`).join('\n'),
    );
    return;
  }

  if (!oauth.accessToken) {
    openSignIn();
    message('Sign in with OpenStreetMap before uploading.');
    return;
  }

  showUpload({
    changes,
    imagery: [...imageryUsed],
    defaultComment: '',
    defaultSource: '',
    onSubmit: async (tags) => {
      try {
        const { changesetId, result, closeError } = await api.commit(tags, changes);
        const reconciled = applyDiffResult(state.graph, result);
        state.acceptServerState(reconciled);
        const host = oauth.endpoint === 'development' ? 'https://master.apis.dev.openstreetmap.org' : 'https://www.openstreetmap.org';
        showUploadSuccess(changesetId, `${host}/changeset/${changesetId}`, changes.length);
        message(
          closeError
            ? `Uploaded ${changes.length} changes in changeset ${changesetId}, but the changeset close request failed: ${closeError}`
            : `Uploaded ${changes.length} changes in changeset ${changesetId}.`,
        );
      } catch (reason) {
        if (reason instanceof OsmConflictError) {
          showConflict(reason.message, () => void downloadArea());
        }
        throw reason;
      }
    },
  });
}

const sidebar = new Sidebar(state, {
  onMessage: message,
  onPreset: (preset) => {
    const selected = state.selectedRefs;
    if (selected.length > 1) {
      const compatible = selected.filter((ref) => canApplyPreset(ref, preset));
      if (compatible.length === 0) {
        message('This preset does not match the selected feature geometries.');
        return;
      }
      state.perform(`Apply ${preset.label} to ${compatible.length} features`, (graph) => {
        for (const ref of compatible) {
          const element = graph.get(ref.type, ref.id);
          if (!element) continue;
          setTags(graph, ref, applyPreset(element.tags, preset));
          if (preset.geometry.includes('area') && element.type === 'way' && !graph.isClosed(element) && new Set(element.nodes).size >= 3) {
            element.nodes.push(element.nodes[0]);
          }
        }
      });
      sidebar.setPanel('tags');
      message(`Applied ${preset.label} to ${compatible.length} selected features.`);
      return;
    }
    const ref = state.firstSelection;
    if (ref && state.graph.has(ref.type, ref.id)) {
      applyPresetTo(ref, preset);
      return;
    }
    pendingPreset = preset;
    const tool: Tool = preset.geometry.includes('node')
      ? 'node'
      : preset.geometry.includes('area')
        ? 'area'
        : preset.geometry.includes('way')
          ? 'line'
          : 'select';
    state.setTool(tool);
    message(`Click the map to place a ${preset.label}, or select an existing feature.`);
  },
  onSelect: (refs) => {
    state.select(refs);
    if (refs.length) sidebar.setPanel('tags');
  },
  onZoomTo: zoomTo,
  getActions: () => map.availableActions(),
  onAction: (id) => map.availableActions().find((action) => action.id === id)?.run(),
  onImagery: (id) => {
    map.setImagery(id);
    sidebar.render();
    const source = findImagery(id);
    message(source.url ? `Background: ${source.name}` : 'Background hidden.');
  },
  onDownload: () => void downloadArea(),
  onImport: importXml,
  onExport: () => {
    downloadFile(`quickedit-${new Date().toISOString().slice(0, 10)}.osm`, serializeOsmDocument(state.graph));
    message('Exported the working copy as OSM XML.');
  },
  onDiscard: discardChanges,
  onUpload: () => void uploadChanges(),
  getToggles: () => ({
    autoload: liveData.enabled,
    featureLabels: map.featureLabelsEnabled,
    referenceLabels: map.referenceLabelsEnabled,
  }),
  getImageryBlacklist: () => imageryBlacklist,
  onToggle: (name, value) => {
    if (name === 'autoload') {
      localStorage.setItem(AUTOLOAD_KEY, value ? 'on' : 'off');
      liveData.setEnabled(value);
      message(value ? 'Loading OSM data as you move the map.' : 'Automatic data loading is off. Use Download map instead.');
    } else if (name === 'featureLabels') {
      map.setFeatureLabels(value);
    } else {
      map.setReferenceLabels(value);
    }
  },
  onAddMember: (relationRef) => {
    if (relationRef.type !== 'relation') return;
    const relationId = relationRef.id;
    showAddMember(async (type, id, role) => {
      if (!state.graph.has(type, id)) {
        try {
          const downloaded = await api.downloadElement(type, id);
          state.mergeServerData(downloaded);
        } catch (reason) {
          showError('Could not download member', (reason as Error).message || String(reason));
          return;
        }
      }
      state.perform('Add relation member', (graph) => {
        addRelationMember(graph, relationId, { type, ref: id, role });
      });
      message(`Added ${type}/${id} to the relation.`);
    });
  },
});

// OSM publishes an imagery blacklist through its capabilities endpoint. Keep it
// in the layer picker so mappers are not offered sources the API disallows.
void api.getCapabilities().then((capabilities) => {
  imageryBlacklist = capabilities.imageryBlacklist;
  sidebar.render();
}).catch((reason) => {
  console.warn('Could not load OSM imagery policy; showing the curated catalogue.', reason);
});

const dataStatus = byId('dataStatus');
function showDataStatus(status: LiveStatus): void {
  dataStatus.classList.toggle('error', status.state === 'error');
  dataStatus.hidden = status.state === 'off' || status.state === 'idle';
  switch (status.state) {
    case 'loading':
      dataStatus.hidden = false;
      dataStatus.innerHTML = '<span class="spinner" aria-hidden="true"></span> Loading map data…';
      break;
    case 'zoom':
      dataStatus.hidden = false;
      dataStatus.textContent = `Zoom in to z${MIN_LOAD_ZOOM} to load OSM data`;
      break;
    case 'error': {
      dataStatus.hidden = false;
      dataStatus.innerHTML = '';
      dataStatus.append(`Couldn’t load map data: ${status.message.slice(0, 120)} `);
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.addEventListener('click', () => void liveData.refresh(true));
      dataStatus.append(retry);
      break;
    }
    default:
      dataStatus.textContent = '';
  }
}

const AUTOLOAD_KEY = 'quickedit.autoload';
const liveData = new LiveData({
  getBounds: () => map.bounds,
  getZoom: () => map.map.getZoom(),
  download: (bounds) => api.downloadMap(bounds),
  merge: (graph) => {
    const added = state.mergeServerData(graph);
    state.setBounds(map.bounds);
    return added;
  },
  onStatus: showDataStatus,
  onLoaded: (added) => message(`Loaded ${added} OSM objects.`),
});
liveData.enabled = localStorage.getItem(AUTOLOAD_KEY) !== 'off';
map.map.on('moveend zoomend', () => liveData.schedule());

function updateStatus(): void {
  undoBtn.disabled = !state.history.canUndo;
  undoBtn.title = state.history.undoLabel ? `Undo ${state.history.undoLabel} (Z)` : 'Undo (Z)';
  redoBtn.disabled = !state.history.canRedo;
  redoBtn.title = state.history.redoLabel ? `Redo ${state.history.redoLabel} (Shift+Z)` : 'Redo (Shift+Z)';

  const changes = computeChanges(state.history.base, state.graph);
  changeBadge.textContent = String(changes.length);
  uploadBtn.classList.toggle('attention', changes.length > 0);
  statusObjects.textContent = `${state.graph.size} objects`;
  const counts = countBySeverity(state.issues);
  statusIssueCount.textContent = counts.error ? `${counts.error} errors` : counts.warning ? `${counts.warning} warnings` : 'No issues';
  statusIssueCount.className = counts.error ? 'warn' : counts.warning ? 'warn' : 'ok';

  for (const button of document.querySelectorAll<HTMLButtonElement>('.tool-btn[data-tool]')) {
    const active = button.dataset.tool === state.tool;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}

state.subscribe(updateStatus);
state.history.onChange(updateStatus);
map.map.on('mousemove', (event: LeafletMouseEvent) => {
  statusCoords.textContent = `${event.latlng.lat.toFixed(5)}, ${event.latlng.lng.toFixed(5)}`;
});
const updateZoom = (): void => {
  statusZoom.textContent = `z${map.map.getZoom()}`;
};
map.map.on('zoomend', updateZoom);
updateZoom();
updateStatus();
updateAuthUi();
oauth.onChange(updateAuthUi);

let autosaveTimer = 0;
state.subscribe(() => {
  window.clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(state.serialize(map.view)));
    } catch {
      // Storage may be disabled or full; editing still works in memory.
    }
  }, 500);
});

for (const button of document.querySelectorAll<HTMLButtonElement>('.tool-btn[data-tool]')) {
  button.addEventListener('click', () => {
    pendingPreset = undefined;
    state.setTool(button.dataset.tool as Tool);
  });
}

byId('searchPanelBtn').addEventListener('click', () => searchInput.focus());
undoBtn.addEventListener('click', () => state.undo());
redoBtn.addEventListener('click', () => state.redo());
uploadBtn.addEventListener('click', () => void uploadChanges());
byId('helpBtn').addEventListener('click', showHelp);

function toggleTheme(): void {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  localStorage.setItem('quickedit.theme', dark ? 'dark' : 'light');
  sidebar.render();
}
byId('themeBtn').addEventListener('click', toggleTheme);

// Collapse / expand and resize the sidebar. The map re-measures itself afterwards.
const app = byId('app');
const inspector = byId('inspector');
const panelToggle = byId('panelToggle');
function setSidebarCollapsed(collapsed: boolean): void {
  app.classList.toggle('sidebar-collapsed', collapsed);
  panelToggle.setAttribute('aria-expanded', String(!collapsed));
  window.setTimeout(() => map.map.invalidateSize(), 0);
}
panelToggle.addEventListener('click', () => setSidebarCollapsed(!app.classList.contains('sidebar-collapsed')));
if (window.matchMedia('(max-width: 760px)').matches) setSidebarCollapsed(true);
for (const tab of document.querySelectorAll<HTMLElement>('.qe-sidebar-tabs [data-panel]')) {
  tab.addEventListener('click', () => {
    if (app.classList.contains('sidebar-collapsed')) setSidebarCollapsed(false);
  });
}
const resizer = byId('sidebarResizer');
resizer.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  resizer.setPointerCapture(event.pointerId);
  resizer.classList.add('dragging');
  document.body.classList.add('resizing');
  const onMove = (move: PointerEvent): void => {
    const width = Math.max(280, Math.min(560, move.clientX));
    document.documentElement.style.setProperty('--sidebar-w', `${width}px`);
    map.map.invalidateSize();
  };
  const onUp = (): void => {
    resizer.removeEventListener('pointermove', onMove);
    resizer.removeEventListener('pointerup', onUp);
    resizer.classList.remove('dragging');
    document.body.classList.remove('resizing');
    const width = parseInt(getComputedStyle(inspector).width, 10);
    try { localStorage.setItem('quickedit.sidebarWidth', String(width)); } catch { /* ignore */ }
    map.map.invalidateSize();
  };
  resizer.addEventListener('pointermove', onMove);
  resizer.addEventListener('pointerup', onUp);
});
new ResizeObserver(() => map.map.invalidateSize()).observe(byId('map'));

// Right-edge map controls and the scale bar in the footer.
byId('zoomInBtn').addEventListener('click', () => map.map.zoomIn());
byId('zoomOutBtn').addEventListener('click', () => map.map.zoomOut());
byId('fitBtn').addEventListener('click', () => {
  if (state.graph.size === 0) message('Nothing to zoom to yet. Zoom in and data will load.');
  else map.fitToData();
});
byId('layersBtn').addEventListener('click', () => {
  if (app.classList.contains('sidebar-collapsed')) setSidebarCollapsed(false);
  sidebar.setPanel('layers');
});
const locateBtn = byId<HTMLButtonElement>('locateBtn');
locateBtn.addEventListener('click', () => {
  if (!navigator.geolocation) {
    toast('Your browser does not support location.', { kind: 'error' });
    return;
  }
  locateBtn.classList.add('busy');
  navigator.geolocation.getCurrentPosition(
    (position) => {
      locateBtn.classList.remove('busy');
      map.map.setView([position.coords.latitude, position.coords.longitude], Math.max(map.map.getZoom(), 18));
    },
    () => {
      locateBtn.classList.remove('busy');
      toast('Could not get your location. Check that location access is allowed for this site.', { kind: 'error' });
    },
    { enableHighAccuracy: true, timeout: 10000 },
  );
});
byId('footerScale').append(L.control.scale({ imperial: false, maxWidth: 110 }).addTo(map.map).getContainer()!);

// Drawing mode bar: live guidance, measurements and touch-friendly buttons.
const drawBar = byId('drawHint');
function updateDrawBar(info: DrawInfo | undefined): void {
  drawBar.hidden = !info;
  if (!info) return;
  const area = info.tool === 'area';
  byId('drawIcon').innerHTML = area ? icons.area : icons.line;
  byId('drawTitle').textContent = info.continuing ? 'Extending line' : area ? 'Drawing an area' : 'Drawing a line';
  const hints: Record<DrawInfo['next'], string> = {
    add: info.count === 0 ? 'Click the map to place the first point. Snaps to roads and nodes; hold Alt to place freely.' : info.canFinish ? 'Keep clicking to add points, or double-click, press Enter or choose Finish.' : area ? 'Click to add at least three points.' : 'Click to add another point.',
    close: 'Click to close the area here and finish.',
    finish: 'Click to finish here.',
    connect: 'Click to connect to this node.',
    join: 'Click to join this line.',
  };
  byId('drawHintText').textContent = hints[info.next];
  const measure = area && info.areaM2 > 0 ? `${Math.round(info.areaM2).toLocaleString()} m²` : info.lengthM > 0 ? (info.lengthM >= 1000 ? `${(info.lengthM / 1000).toFixed(2)} km` : `${Math.round(info.lengthM)} m`) : '';
  byId('drawMeasure').textContent = measure;
  byId<HTMLButtonElement>('drawFinishBtn').disabled = !info.canFinish;
  byId<HTMLButtonElement>('drawUndoBtn').disabled = info.count === 0;
}
byId('drawFinishBtn').addEventListener('click', () => map.finishDrawing());
byId('drawUndoBtn').addEventListener('click', () => map.undoVertex());
byId('drawCancelBtn').addEventListener('click', () => {
  if (map.hasDraft) map.cancelDrawing();
  else state.setTool('select');
});
state.subscribe(() => updateDrawBar(state.tool === 'line' || state.tool === 'area' ? { tool: state.tool, count: 0, lengthM: 0, areaM2: 0, canFinish: false, continuing: false, next: 'add' } : undefined));

// Open the right panel automatically: "What is this?" for untagged things, Tags otherwise.
let lastSelection = '';
state.subscribe(() => {
  const key = [...state.selection].sort().join(',');
  if (key === lastSelection) return;
  lastSelection = key;
  if (state.selection.size === 0) {
    if (sidebar.panel === 'tags') sidebar.setPanel('presets');
    return;
  }
  if (sidebar.panel !== 'presets' && sidebar.panel !== 'tags') return;
  const ref = state.firstSelection;
  const element = ref && state.graph.get(ref.type, ref.id);
  sidebar.setPanel(element && Object.keys(element.tags).length > 0 ? 'tags' : 'presets');
});

loginBtn.addEventListener('click', () => {
  if (oauth.accessToken) {
    showAccount(account, oauth, () => updateAuthUi());
  } else {
    openSignIn();
  }
});

let searchMatches: ElementRef[] = [];
let searchPosition = 0;
function runSearch(): void {
  const query = searchInput.value.trim();
  const result = searchGraph(state.graph, query);
  if (!query) {
    searchMatches = [];
    searchCount.textContent = '';
    state.clearSelection();
    updateBatchBar();
    return;
  }
  searchMatches = [...result.keys].map((key) => {
    const [type, id] = key.split('/');
    return { type: type as ElementRef['type'], id: Number(id) };
  });
  searchCount.textContent = result.error ? 'syntax error' : `${searchMatches.length} found`;
  updateBatchBar();
  searchPosition = 0;
  if (searchMatches.length) {
    state.select([searchMatches[0]]);
    zoomTo([searchMatches[0]]);
  }
}
searchInput.addEventListener('input', runSearch);
searchInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || searchMatches.length === 0) return;
  event.preventDefault();
  searchPosition = (searchPosition + (event.shiftKey ? -1 : 1) + searchMatches.length) % searchMatches.length;
  const ref = searchMatches[searchPosition];
  state.select([ref]);
  zoomTo([ref]);
  searchCount.textContent = `${searchPosition + 1}/${searchMatches.length}`;
});

const batchBar = byId('batchBar');
function updateBatchBar(): void {
  batchBar.hidden = searchMatches.length === 0 && state.selection.size < 2;
}
state.subscribe(updateBatchBar);

byId('selectMatchesBtn').addEventListener('click', () => {
  if (searchMatches.length === 0) return;
  state.select(searchMatches);
  message(`Selected ${searchMatches.length} objects. Edit their tags or delete them together.`);
});
byId('batchTagBtn').addEventListener('click', () => {
  const refs = state.selectedRefs;
  if (refs.length === 0) {
    message('Select objects first — search, then choose “Select all matches”.');
    return;
  }
  showBatchTag(refs.length, (key, value) => {
    state.perform(`Set ${key} on ${refs.length} objects`, (graph) => {
      for (const ref of refs) setTag(graph, ref, key, value);
    });
    message(value ? `Set ${key}=${value} on ${refs.length} objects.` : `Removed ${key} from ${refs.length} objects.`);
  });
});
byId('batchDeleteBtn').addEventListener('click', () => {
  const count = state.selectedRefs.length;
  if (count === 0) {
    message('Select objects first — search, then choose “Select all matches”.');
    return;
  }
  showConfirm(`Delete ${count} objects?`, 'They and anything that only existed because of them are removed. You can undo this.', deleteSelection);
});

function deleteSelection(): void {
  map.deleteSelection();
}

document.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement | null;
  if (target?.isContentEditable || target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  const key = event.key;
  const lower = key.toLowerCase();
  const drawing = state.tool === 'line' || state.tool === 'area';
  let handled = true;
  const setTool = (tool: Tool): void => {
    pendingPreset = undefined;
    state.setTool(tool);
  };
  switch (lower) {
    case 'v': setTool('select'); break;
    case 'n': case '1': setTool('node'); break;
    case 'l': case '2': setTool('line'); break;
    case 'a': case '3': setTool('area'); break;
    case 'z':
      if (drawing && map.undoVertex()) break;
      event.shiftKey ? state.redo() : state.undo();
      break;
    case 'x': map.splitSelected(); break;
    case 'r': map.reverseSelected(); break;
    case 'm': map.mergeSelected(); break;
    case 'q': map.squareSelected(); break;
    case 's': void uploadChanges(); break;
    case 'f': event.preventDefault(); searchInput.focus(); searchInput.select(); break;
    case 't': sidebar.setPanel(state.selection.size ? 'tags' : 'presets'); break;
    case 'e': sidebar.setPanel('validation'); break;
    case 'c': sidebar.setPanel('changes'); break;
    case 'b': sidebar.setPanel('layers'); break;
    case 'd': toggleTheme(); break;
    case '+':
    case '=': map.map.zoomIn(); break;
    case '-': map.map.zoomOut(); break;
    default:
      if (key === '?') showHelp();
      else if (key === 'Enter') map.finishDrawing();
      else if (key === 'Escape') {
        if (map.hasDraft) map.cancelDrawing();
        else if (state.selection.size) state.clearSelection();
        else if (state.tool !== 'select') setTool('select');
      } else if (key === 'Backspace' || key === 'Delete') {
        // While drawing, Backspace steps back one point instead of deleting the selection.
        if (drawing) map.undoVertex();
        else deleteSelection();
      } else handled = false;
  }
  if (handled) event.preventDefault();
});

void (async () => {
  const backend = await initCore();
  // The editor may have validated once with the TS fallback during startup.
  // Re-run validation after WASM becomes available so the active core is used.
  state.validate();
  state.notify();
  try {
    const completed = await oauth.handleCallback();
    if (completed) message('Signed in with OpenStreetMap. Ready to map!');
  } catch (reason) {
    showError('Sign-in failed', oauthErrorMessage(reason));
  }
  updateAuthUi();
  liveData.setEnabled(liveData.enabled);
  console.info(`QuickEdit core: ${backend} / ${import.meta.env.VITE_APP_VERSION ?? 'alpha'}`);
})();

