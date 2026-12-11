import { type EditorState } from '../core/state';
import { setTag, setTags } from '../core/operations';
import { type ElementRef, type OsmElement, displayName } from '../core/types';
import { type Preset, categories, matchPreset, presets, searchPresets } from '../core/presets';
import { countBySeverity } from '../core/validation';
import { areaSquareMeters, computeChanges, coreBackend, coreVersion, lengthMeters } from '../wasm/bridge';
import { findImagery, imagerySources } from '../imagery/sources';
import { geometryIcon, icons, presetIcon } from './icons';
import type { EditAction } from './map';

export type PanelId = 'presets' | 'tags' | 'validation' | 'changes' | 'layers';

export interface SidebarCallbacks {
  onMessage(message: string): void;
  onPreset(preset: Preset): void;
  onSelect(refs: ElementRef[]): void;
  onZoomTo(refs: ElementRef[]): void;
  onImagery(id: string): void;
  onDownload(): void;
  onImport(): void;
  onExport(): void;
  onDiscard(): void;
  onUpload(): void;
  onAddMember(ref: ElementRef): void;
  getActions(): EditAction[];
  onAction(id: EditAction['id']): void;
  getToggles(): SidebarToggles;
  getImageryBlacklist(): RegExp[];
  onToggle(name: keyof SidebarToggles, value: boolean): void;
}

export interface SidebarToggles {
  autoload: boolean;
  featureLabels: boolean;
  referenceLabels: boolean;
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const shortId = (ref: ElementRef): string => `${ref.type[0].toUpperCase()}${Math.abs(ref.id)}`;

/** The right-hand panel stack, rendered from EditorState. */
export class Sidebar {
  panel: PanelId = 'presets';
  private content: HTMLElement;
  private presetQuery = '';
  private presetLimit = 120;
  private showMorePresetFields = false;
  private tagView: 'list' | 'text' = 'list';
  private unsubscribe: () => void;

  constructor(
    private state: EditorState,
    private callbacks: SidebarCallbacks,
  ) {
    this.content = document.querySelector<HTMLElement>('#sidebarContent')!;
    this.unsubscribe = state.subscribe(() => this.render());

    for (const tab of document.querySelectorAll<HTMLButtonElement>('.qe-sidebar-tabs [data-panel]')) {
      tab.addEventListener('click', () => this.setPanel(tab.dataset.panel as PanelId));
    }

    this.content.addEventListener('click', (event) => this.handleClick(event));
    this.content.addEventListener('change', (event) => this.handleChange(event));
    this.content.addEventListener('input', (event) => {
      const input = event.target as HTMLInputElement;
      if (input.id !== 'presetSearch') return;
      this.presetQuery = input.value;
      this.presetLimit = 120;
      const cursor = input.selectionStart;
      this.render();
      const next = this.content.querySelector<HTMLInputElement>('#presetSearch');
      next?.focus();
      if (cursor !== null) next?.setSelectionRange(cursor, cursor);
    });
    this.content.addEventListener('keydown', (event) => {
      const input = event.target as HTMLInputElement;
      if (event.key !== 'Enter') return;
      if (input.id === 'newTagKey' || input.id === 'newTagValue') this.addTag();
    });

    this.render();
  }

  destroy(): void {
    this.unsubscribe();
  }

  setPanel(panel: PanelId): void {
    this.panel = panel;
    for (const tab of document.querySelectorAll<HTMLElement>('.qe-sidebar-tabs [data-panel]')) {
      const active = tab.dataset.panel === panel;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    this.content.scrollTop = 0;
    this.render();
  }

  render(): void {
    const active = document.activeElement as HTMLInputElement | null;
    const activeId = active?.id;
    const cursor = active instanceof HTMLInputElement ? active.selectionStart : null;

    switch (this.panel) {
      case 'presets':
        this.content.innerHTML = this.presetsHtml();
        break;
      case 'tags':
        this.content.innerHTML = this.tagsHtml();
        break;
      case 'validation':
        this.content.innerHTML = this.validationHtml();
        break;
      case 'changes':
        this.content.innerHTML = this.changesHtml();
        break;
      case 'layers':
        this.content.innerHTML = this.layersHtml();
        break;
    }

    this.updateBadges();

    if (activeId) {
      const replacement = this.content.querySelector<HTMLInputElement>(`#${CSS.escape(activeId)}`);
      if (replacement) {
        replacement.focus();
        if (cursor !== null) replacement.setSelectionRange(cursor, cursor);
      }
    }
  }

  private updateBadges(): void {
    const counts = countBySeverity(this.state.issues);
    const problems = counts.error + counts.warning;
    const issueBadge = document.getElementById('issueTabBadge');
    if (issueBadge) {
      issueBadge.hidden = problems === 0;
      issueBadge.textContent = String(problems);
    }
    const changeBadge = document.getElementById('changeTabBadge');
    if (changeBadge) {
      const total = computeChanges(this.state.history.base, this.state.graph).length;
      changeBadge.hidden = total === 0;
      changeBadge.textContent = String(total);
    }
  }

  private selectionElement(): OsmElement | undefined {
    const ref = this.state.firstSelection;
    return ref ? this.state.graph.get(ref.type, ref.id) : undefined;
  }

  private presetsHtml(): string {
    const element = this.selectionElement();
    const ref = this.state.firstSelection;
    const header = element && ref ? this.elementHeaderHtml(element, ref) : '';
    let found = searchPresets(this.presetQuery);
    if (element?.type === 'node') {
      found = found.filter((preset) => preset.geometry.includes('node'));
    } else if (element?.type === 'way') {
      const closed = this.state.graph.isClosed(element);
      found = found.filter((preset) =>
        closed ? preset.geometry.includes('area') : preset.geometry.includes('way'),
      );
    } else if (element?.type === 'relation') {
      found = found.filter((preset) => preset.geometry.includes('relation'));
    } else if (this.presetQuery) {
      // With nothing selected, suggest presets that can start with a point.
      found = found.filter((preset) => preset.geometry.includes('node'));
    }

    const totalFound = found.length;
    found = found.slice(0, this.presetLimit);

    const geoIcons = (preset: Preset): string =>
      (['node', 'way', 'area'] as const).filter((g) => preset.geometry.includes(g)).map((g) => geometryIcon(g)).join('');
    const grouped = categories
      .map((category) => {
        const items = found.filter((preset) => preset.category === category);
        if (items.length === 0) return '';
        return `<div class="preset-category">${escapeHtml(category)}</div><div class="preset-list">${items
          .map(
            (preset) => `<button class="preset-item" data-action="preset" data-id="${escapeHtml(preset.id)}" title="${element ? 'Apply' : 'Add'} ${escapeHtml(preset.label)}"><span class="pi-icon">${presetIcon(preset)}</span><span class="pi-text"><strong>${escapeHtml(preset.label)}</strong><small>${escapeHtml(Object.entries(preset.tags).map(([k, v]) => `${k}=${v}`).join(', '))}</small></span><span class="pi-geo">${geoIcons(preset)}</span></button>`,
          )
          .join('')}</div>`;
      })
      .join('');

    const intro = element
      ? `<div class="panel-title">What is this? <span class="muted">${Math.min(totalFound, this.presetLimit)}${totalFound > this.presetLimit ? ` of ${totalFound}` : ''} types</span></div>`
      : `<div class="panel-title">Add a feature <span class="muted">${Math.min(totalFound, this.presetLimit)}${totalFound > this.presetLimit ? ` of ${totalFound}` : ''} types</span></div>`;
    return `${header}${this.actionsHtml()}
      <div class="panel-section">
        ${intro}
        <input id="presetSearch" class="preset-search" type="search" placeholder="Search feature types…" value="${escapeHtml(this.presetQuery)}" aria-label="Search feature types" />
        ${found.length ? grouped : '<div class="panel-empty"><strong>No match</strong>Try a different word, or add tags by hand in the Tags tab.</div>'}
        ${totalFound > this.presetLimit ? '<button type="button" class="qe-btn secondary" data-action="preset-more">Show more presets</button>' : ''}
        ${element ? '' : '<div class="hint-box" style="margin-top:14px">Pick a type, then click the map to place it. Or choose a drawing tool in the toolbar and pick the type afterwards.</div>'}
      </div>`;
  }

  /** Buttons for what can be done with the current selection (split, reverse, delete…). */
  private actionsHtml(): string {
    const actions = this.callbacks.getActions();
    if (actions.length === 0) return '';
    return `<div class="action-row">${actions
      .map((action) => `<button type="button" data-action="edit-${action.id}" class="${action.danger ? 'danger' : ''}" title="${escapeHtml(action.label)}${action.key ? ` (${escapeHtml(action.key)})` : ''}">${action.icon}<span>${escapeHtml(action.id === 'zoom' ? 'Zoom to' : action.id === 'copy' ? 'Copy' : action.label.split(' ')[0])}</span></button>`)
      .join('')}</div>`;
  }

  private elementHeaderHtml(element: OsmElement, ref: ElementRef): string {
    const preset = matchPreset(element);
    const kind = element.type === 'node' ? 'node' : element.type === 'way' ? (this.state.graph.isClosed(element) ? 'area' : 'way') : 'relation';
    const icon = preset ? presetIcon(preset) : geometryIcon(kind);
    const isVertex = element.type === 'node' && this.state.graph.parentWays(element.id).length > 0;
    const kindLabel = preset?.label ?? (kind === 'node' ? (isVertex ? 'Vertex' : 'Point') : kind === 'area' ? 'Area' : kind === 'way' ? 'Line' : 'Relation');
    const extra = this.state.selection.size > 1 ? ` · +${this.state.selection.size - 1} more selected` : '';
    return `<div class="element-header"><span class="element-icon">${icon}</span><div class="element-text"><strong>${escapeHtml(Object.keys(element.tags).length ? displayName(element) : `Untagged ${kindLabel.toLowerCase()}`)}</strong><small>${escapeHtml(kindLabel)} · ${shortId(ref)}${element.id < 0 ? ' <span class="new-pill">New</span>' : ` · v${element.version}`}${extra}</small></div></div>`;
  }

  private tagsHtml(): string {
    const element = this.selectionElement();
    if (!element || !this.state.firstSelection) {
      return `<div class="panel-empty"><strong>Nothing selected</strong>Click a point, line or area on the map to see and edit its tags.</div>`;
    }
    const ref = this.state.firstSelection;
    const entries = Object.entries(element.tags);
    const preset = matchPreset(element);
    const fields = preset
      ? `<div class="panel-section"><div class="panel-title">${presetIcon(preset)} ${escapeHtml(preset.label)} <span class="muted">details</span></div>${[...preset.fields, ...(this.showMorePresetFields ? preset.moreFields : [])]
          .map(
            (field) => `<div class="field-group"><label for="field-${escapeHtml(field.key)}">${escapeHtml(field.label)}</label>${
              field.type === 'checkbox'
                ? `<input id="field-${escapeHtml(field.key)}" data-action="field" data-key="${escapeHtml(field.key)}" type="checkbox" value="yes" ${element.tags[field.key] === 'yes' ? 'checked' : ''} />`
                : field.type === 'select'
                ? `<select id="field-${escapeHtml(field.key)}" data-action="field" data-key="${escapeHtml(field.key)}"><option value=""></option>${(field.options ?? ['yes', 'no'])
                    .map((option) => `<option value="${escapeHtml(option)}" ${element.tags[field.key] === option ? 'selected' : ''}>${escapeHtml(field.optionLabels?.[option] ?? option)}</option>`)
                    .join('')}</select>`
                : field.type === 'combo'
                ? `<input id="field-${escapeHtml(field.key)}" data-action="field" data-key="${escapeHtml(field.key)}" list="field-options-${escapeHtml(field.id)}" placeholder="${escapeHtml(field.placeholder ?? '')}" value="${escapeHtml(element.tags[field.key] ?? '')}" /><datalist id="field-options-${escapeHtml(field.id)}">${(field.options ?? []).map((option) => `<option value="${escapeHtml(option)}">${escapeHtml(field.optionLabels?.[option] ?? option)}</option>`).join('')}</datalist>`
                : `<input id="field-${escapeHtml(field.key)}" data-action="field" data-key="${escapeHtml(field.key)}" type="${field.type === 'number' ? 'number' : 'text'}" placeholder="${escapeHtml(field.placeholder ?? '')}" value="${escapeHtml(element.tags[field.key] ?? '')}" />`
            }</div>`,
          )
          .join('')}${preset.moreFields.length ? `<button type="button" class="qe-btn secondary" data-action="preset-more-fields">${this.showMorePresetFields ? 'Fewer fields' : `More fields (${preset.moreFields.length})`}</button>` : ''}</div>`
      : '';

    const textValue = entries.map(([key, value]) => `${key}=${value}`).join('\n');
    const rows = this.tagView === 'text'
      ? `<textarea id="tagText" class="tag-text" spellcheck="false" aria-label="Tags as text" placeholder="key=value, one per line">${escapeHtml(textValue)}</textarea><div class="muted" style="margin-top:4px;font-size:11.5px">One tag per line as key=value. Changes apply when you click away.</div>`
      : entries.length
      ? entries
          .map(
            ([key, value], index) => `<div class="tag-row">
              <input aria-label="Tag key ${index + 1}" data-action="tag-key" data-index="${index}" value="${escapeHtml(key)}" />
              <input aria-label="Tag value ${index + 1}" data-action="tag-value" data-index="${index}" value="${escapeHtml(value)}" />
              <button data-action="remove-tag" data-index="${index}" title="Remove tag" aria-label="Remove ${escapeHtml(key)}">×</button>
            </div>`,
          )
          .join('')
      : '<div class="panel-empty"><strong>No tags yet</strong>Choose a type in the Features tab, or add a tag below.</div>';

    const facts: string[] = [];
    if (element.type === 'node') {
      facts.push(`${element.lat.toFixed(6)}, ${element.lon.toFixed(6)}`);
    } else if (element.type === 'way') {
      const nodes = this.state.graph.wayNodes(element);
      facts.push(`${nodes.length} nodes`);
      if (nodes.length >= 2) {
        facts.push(`${Math.round(lengthMeters(nodes)).toLocaleString()} m`);
        if (this.state.graph.isClosed(element)) facts.push(`${Math.round(areaSquareMeters(nodes)).toLocaleString()} m²`);
      }
    } else {
      const complete = element.members.filter((member) => this.state.graph.has(member.type, member.ref)).length;
      facts.push(`${complete}/${element.members.length} members present`);
    }

    const members =
      element.type === 'relation'
        ? `<div class="panel-section"><div class="panel-title">Members <span class="muted">${element.members.length}</span></div>
            ${element.members
              .map(
                (member, index) => `<div class="tag-row">
                  <input aria-label="Member ${index + 1} role" data-action="member-role" data-index="${index}" value="${escapeHtml(member.role)}" placeholder="role" />
                  <input aria-label="Member ${index + 1}" value="${escapeHtml(`${member.type}/${member.ref}`)}" readonly />
                  <button data-action="remove-member" data-index="${index}" title="Remove member">×</button>
                </div>`,
              )
              .join('') || '<div class="panel-empty">No members.</div>'}
            <div class="add-row"><button class="qe-btn secondary small" data-action="add-member" type="button">Add selected feature…</button></div>
          </div>`
        : '';

    return `${this.elementHeaderHtml(element, ref)}${this.actionsHtml()}
      <div class="hint-box" style="margin-bottom:14px">${facts.join(' · ')}</div>
      ${fields}
      <div class="panel-section"><div class="panel-title">Tags <span class="seg" role="group" aria-label="Tag view"><button type="button" data-action="tag-view" data-view="list" class="${this.tagView === 'list' ? 'active' : ''}">${icons.list}List</button><button type="button" data-action="tag-view" data-view="text" class="${this.tagView === 'text' ? 'active' : ''}">${icons.text}Text</button></span></div>${rows}
        ${this.tagView === 'text' ? '' : `<div class="add-row">
          <input id="newTagKey" placeholder="key" aria-label="New tag key" />
          <input id="newTagValue" placeholder="value" aria-label="New tag value" />
          <button class="qe-btn secondary small" data-action="add-tag" type="button">Add</button>
        </div>`}
      </div>
      ${members}
      ${
        element.id < 0
          ? '<div class="hint-box">New object — it will be created on the server when you upload.</div>'
          : `<div class="hint-box">Existing object · last known version ${element.version}${element.user ? ` by ${escapeHtml(element.user)}` : ''}.</div>`
      }`;
  }

  private validationHtml(): string {
    const counts = countBySeverity(this.state.issues);
    const issues = this.state.issues;
    return `<div class="panel-section">
      <div class="panel-title">Validation <span class="muted">${issues.length} total</span></div>
      <div class="hint-box" style="margin-bottom:12px">${counts.error} errors · ${counts.warning} warnings · ${counts.info} hints</div>
      ${
        issues.length
          ? issues
              .map(
                (issue, index) => `<div class="issue-item ${issue.severity}" data-action="select-issue" data-index="${index}" role="button" tabindex="0">
                  <span class="issue-dot"></span><div><strong>${escapeHtml(issue.message)}</strong>${issue.detail ? `<small>${escapeHtml(issue.detail)}</small>` : ''}</div>
                </div>`,
              )
              .join('')
          : '<div class="panel-empty">Looks good — no issues found.</div>'
      }
    </div>`;
  }

  private changesHtml(): string {
    const changes = computeChanges(this.state.history.base, this.state.graph);
    const counts = changes.reduce(
      (acc, change) => ({ ...acc, [change.action]: acc[change.action] + 1 }),
      { create: 0, update: 0, delete: 0 },
    );
    return `<div class="panel-section">
      <div class="panel-title">Changes <span class="muted">${changes.length} total</span></div>
      <div class="hint-box" style="margin-bottom:12px">${counts.create} created · ${counts.update} modified · ${counts.delete} deleted</div>
      ${
        changes.length
          ? changes
              .map(
                (change, index) => `<div class="change-item" data-action="select-change" data-index="${index}" role="button" tabindex="0">
                  <span class="action-pill">${change.action}</span>
                  <div><strong>${escapeHtml(displayName(change.element))}</strong><small>${shortId({ type: change.element.type, id: change.element.id })} · ${Object.keys(change.element.tags).length} tags</small></div>
                </div>`,
              )
              .join('')
          : '<div class="panel-empty">No unsaved changes. Download data or start drawing.</div>'
      }
    </div>
    <div class="panel-section">
      <div class="panel-title">Data</div>
      <div class="add-row"><button class="qe-btn secondary small" data-action="download" type="button">Download map</button><button class="qe-btn secondary small" data-action="import" type="button">Import XML</button></div>
      <div class="add-row"><button class="qe-btn secondary small" data-action="export" type="button">Export XML</button><button class="qe-btn ghost small" data-action="discard" type="button">Discard changes</button></div>
      <div class="add-row"><button class="qe-btn small" data-action="upload" type="button">Review & upload…</button></div>
      <div class="hint-box" style="margin-top:12px">Downloaded data is merged into your working copy. Upload opens a review dialog before touching the OSM API.</div>
    </div>
    <div class="panel-section"><div class="panel-title">Core</div><div class="hint-box">${coreBackend() === 'wasm' ? 'Rust/WebAssembly' : 'TypeScript'} core · ${escapeHtml(coreVersion())}</div></div>`;
  }

  private layersHtml(): string {
    const current = findImagery(localStorage.getItem('quickedit.imagery') ?? 'esri-world-imagery');
    const blacklist = this.callbacks.getImageryBlacklist();
    const isBlocked = (url: string): boolean => blacklist.some((pattern) => {
      pattern.lastIndex = 0;
      return pattern.test(url);
    });
    const available = imagerySources.filter((source) => !source.url || !isBlocked(source.url));
    const currentBlocked = Boolean(current.url && isBlocked(current.url));
    return `<div class="panel-section">
      <div class="panel-title">Imagery & layers <span class="muted">${available.length}</span></div>
      ${currentBlocked ? '<div class="hint-box" style="margin-bottom:10px">The current imagery source is listed as unavailable by the OpenStreetMap API. Choose another background before uploading.</div>' : ''}
      ${available
        .map(
          (source) => `<div class="layer-item ${source.id === current.id ? 'active' : ''}" data-action="imagery" data-id="${escapeHtml(source.id)}" role="button" tabindex="0">
            <span class="layer-preview">${source.icon}</span>
            <div style="min-width:0"><strong>${escapeHtml(source.name)}</strong><small>${escapeHtml(source.category)}</small><span class="layer-license">${escapeHtml(source.note ?? source.attribution.replace(/<[^>]+>/g, '').slice(0, 90))}</span></div>
          </div>`,
        )
        .join('')}
    </div>
    <div class="panel-section">
      <div class="panel-title">Map data & names</div>
      <label class="toggle-row"><input type="checkbox" data-action="toggle-autoload" ${this.callbacks.getToggles().autoload ? 'checked' : ''} /><span>Load OSM data as I move the map<small>Downloads what is in view at zoom 16 and closer.</small></span></label>
      <label class="toggle-row"><input type="checkbox" data-action="toggle-feature-labels" ${this.callbacks.getToggles().featureLabels ? 'checked' : ''} /><span>Show names of mapped features<small>Streets, buildings, places and points of interest.</small></span></label>
      <label class="toggle-row"><input type="checkbox" data-action="toggle-reference-labels" ${this.callbacks.getToggles().referenceLabels ? 'checked' : ''} /><span>Town &amp; street names on aerial imagery<small>Names-only overlay so you can tell where you are.</small></span></label>
    </div>
    <div class="panel-section">
      <div class="panel-title">MapTiler key</div>
      <input id="maptilerKey" type="text" placeholder="Paste your free API key" value="${escapeHtml(localStorage.getItem('quickedit.maptilerKey') ?? '')}" aria-label="MapTiler API key" />
      <div class="hint-box" style="margin-top:10px">Optional. QuickEdit never ships an API key. The key is stored only in this browser.</div>
    </div>
    <div class="panel-section"><div class="hint-box">Always attribute imagery in your changeset comment. See IMAGERY.md for provider terms.</div></div>`;
  }

  private handleClick(event: MouseEvent): void {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const ref = this.state.firstSelection;
    const element = this.selectionElement();

    if (action?.startsWith('edit-')) {
      this.callbacks.onAction(action.slice(5) as EditAction['id']);
      return;
    }
    switch (action) {
      case 'preset-more':
        this.presetLimit += 120;
        this.render();
        return;
      case 'preset-more-fields':
        this.showMorePresetFields = !this.showMorePresetFields;
        this.render();
        return;
      case 'preset': {
        this.showMorePresetFields = false;
        const preset = presets.find((item) => item.id === target.dataset.id);
        if (preset) this.callbacks.onPreset(preset);
        return;
      }
      case 'remove-tag': {
        if (!element || !ref) return;
        const index = Number(target.dataset.index);
        const tags = Object.fromEntries(Object.entries(element.tags).filter((_, i) => i !== index));
        this.state.perform('Remove tag', (graph) => setTags(graph, ref, tags));
        return;
      }
      case 'add-tag':
        this.addTag();
        return;
      case 'tag-view':
        this.tagView = target.dataset.view === 'text' ? 'text' : 'list';
        this.render();
        return;
      case 'remove-member': {
        if (element?.type !== 'relation' || !ref) return;
        const index = Number(target.dataset.index);
        this.state.perform('Remove relation member', (graph) => {
          const relation = graph.relation(ref.id);
          if (relation) relation.members.splice(index, 1);
        });
        return;
      }
      case 'add-member':
        if (ref) this.callbacks.onAddMember(ref);
        return;
      case 'select-issue': {
        const issue = this.state.issues[Number(target.dataset.index)];
        if (!issue) return;
        this.callbacks.onSelect(issue.refs);
        this.callbacks.onZoomTo(issue.refs);
        return;
      }
      case 'select-change': {
        const changes = computeChanges(this.state.history.base, this.state.graph);
        const change = changes[Number(target.dataset.index)];
        if (!change) return;
        this.callbacks.onSelect([{ type: change.element.type, id: change.element.id }]);
        this.callbacks.onZoomTo([{ type: change.element.type, id: change.element.id }]);
        return;
      }
      case 'imagery':
        this.callbacks.onImagery(target.dataset.id ?? 'none');
        return;
      case 'download':
        this.callbacks.onDownload();
        return;
      case 'import':
        this.callbacks.onImport();
        return;
      case 'export':
        this.callbacks.onExport();
        return;
      case 'discard':
        this.callbacks.onDiscard();
        return;
      case 'upload':
        this.callbacks.onUpload();
        return;
    }
  }

  private handleChange(event: Event): void {
    const input = event.target as HTMLInputElement | HTMLSelectElement;
    const action = input.dataset.action;
    const element = this.selectionElement();
    const ref = this.state.firstSelection;
    if (action === 'toggle-autoload') {
      this.callbacks.onToggle('autoload', (input as HTMLInputElement).checked);
      return;
    }
    if (action === 'toggle-feature-labels') {
      this.callbacks.onToggle('featureLabels', (input as HTMLInputElement).checked);
      return;
    }
    if (action === 'toggle-reference-labels') {
      this.callbacks.onToggle('referenceLabels', (input as HTMLInputElement).checked);
      return;
    }

    if (input.id === 'tagText' && element && ref) {
      const tags: Record<string, string> = {};
      for (const line of (input as unknown as HTMLTextAreaElement).value.split('\n')) {
        const at = line.indexOf('=');
        if (at < 1) continue;
        const key = line.slice(0, at).trim();
        const value = line.slice(at + 1).trim();
        if (key && value && !/\s/.test(key)) tags[key] = value;
      }
      this.state.perform('Edit tags', (graph) => setTags(graph, ref, tags));
      return;
    }

    if (input.id === 'maptilerKey') {
      localStorage.setItem('quickedit.maptilerKey', input.value.trim());
      this.callbacks.onImagery(localStorage.getItem('quickedit.imagery') ?? 'esri-world-imagery');
      this.callbacks.onMessage('MapTiler key saved in this browser.');
      return;
    }

    if (!element || !ref) return;

    if (action === 'tag-key' || action === 'tag-value' || action === 'remove-tag') {
      const index = Number(input.dataset.index);
      const entries = Object.entries(element.tags);
      if (action === 'tag-key') {
        const oldKey = entries[index]?.[0];
        const newKey = input.value.trim();
        if (!oldKey || !newKey || newKey === oldKey || newKey in element.tags) {
          this.render();
          return;
        }
        const tags = Object.fromEntries(entries.map(([key, value]) => [key === oldKey ? newKey : key, value]));
        this.state.perform('Rename tag', (graph) => setTags(graph, ref, tags));
      } else if (action === 'tag-value') {
        const key = entries[index]?.[0];
        if (key) this.state.perform('Edit tag', (graph) => setTag(graph, ref, key, input.value));
      }
      return;
    }

    if (action === 'field' && input.dataset.key) {
      const value = input instanceof HTMLInputElement && input.type === 'checkbox' ? (input.checked ? 'yes' : 'no') : input.value;
      this.state.perform('Edit details', (graph) => setTag(graph, ref, input.dataset.key!, value));
      return;
    }

    if (action === 'member-role' && element.type === 'relation') {
      const index = Number(input.dataset.index);
      this.state.perform('Edit member role', (graph) => {
        const relation = graph.relation(ref.id);
        if (relation?.members[index]) relation.members[index].role = input.value.trim();
      });
      return;
    }

    if (input.id === 'presetSearch') this.render();
  }

  private addTag(): void {
    const ref = this.state.firstSelection;
    if (!ref) return;
    const keyInput = this.content.querySelector<HTMLInputElement>('#newTagKey');
    const valueInput = this.content.querySelector<HTMLInputElement>('#newTagValue');
    const key = keyInput?.value.trim() ?? '';
    const value = valueInput?.value.trim() ?? '';
    if (!key || !value) {
      this.callbacks.onMessage('Enter both a tag key and a value.');
      return;
    }
    if (/\s/.test(key)) {
      this.callbacks.onMessage('Tag keys cannot contain spaces.');
      return;
    }
    this.state.perform('Add tag', (graph) => setTag(graph, ref, key, value));
    this.callbacks.onMessage(`Added ${key}=${value}`);
  }
}
