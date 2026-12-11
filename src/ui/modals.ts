import { endpoints, OAuth2, oauthErrorMessage, type EndpointName } from '../api/oauth';
import { shortcuts } from '../core/shortcuts';
import { type Change, displayName } from '../core/types';
import { type OsmUser } from '../api/client';

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface ModalAction {
  label: string;
  kind?: 'primary' | 'secondary' | 'ghost';
  onClick?: (close: () => void, card: HTMLElement) => void | Promise<void>;
}

export interface ModalOptions {
  title: string;
  description?: string;
  bodyHtml?: string;
  actions: ModalAction[];
  onOpen?: (card: HTMLElement) => void;
}

/** Accessible, dependency-free modal used by all editor dialogs. */
export function openModal(options: ModalOptions): () => void {
  const root = document.querySelector<HTMLElement>('#modalRoot')!;
  root.replaceChildren();
  const shade = document.createElement('div');
  shade.className = 'modal-shade';
  shade.setAttribute('role', 'presentation');
  const card = document.createElement('div');
  card.className = 'modal-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', options.title);
  card.innerHTML = `<h2>${escapeHtml(options.title)}</h2>${
    options.description ? `<p>${escapeHtml(options.description)}</p>` : ''
  }${options.bodyHtml ?? ''}`;

  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  const close = (): void => {
    document.removeEventListener('keydown', onKey);
    shade.remove();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };

  for (const action of options.actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `qe-btn ${action.kind ?? 'secondary'}`;
    button.textContent = action.label;
    button.addEventListener('click', async () => {
      if (action.onClick) await action.onClick(close, card);
    });
    actions.append(button);
  }
  card.append(actions);
  shade.append(card);
  shade.addEventListener('mousedown', (event) => {
    if (event.target === shade) close();
  });
  root.append(shade);
  document.addEventListener('keydown', onKey);
  options.onOpen?.(card);
  card.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement>('input, textarea, button')?.focus();
  return close;
}

export function closeModal(): void {
  document.querySelector<HTMLElement>('#modalRoot')?.replaceChildren();
}

export function showHelp(): void {
  const groups = [...new Set(shortcuts.map((shortcut) => shortcut.group))];
  const body = `<div class="shortcut-grid">${groups
    .map(
      (group) => `<h4>${escapeHtml(group)}</h4>${shortcuts
        .filter((shortcut) => shortcut.group === group)
        .map(
          (shortcut) => `<div class="shortcut-row"><span>${escapeHtml(shortcut.label)}</span><kbd>${escapeHtml(shortcut.keys.join(' / '))}</kbd></div>`,
        )
        .join('')}`,
    )
    .join('')}</div>`;
  openModal({ title: 'Keyboard shortcuts', description: 'Work at map speed — inspired by iD and JOSM.', bodyHtml: body, actions: [{ label: 'Got it', kind: 'primary' }] });
}

export function showAuth(redirectUri: string, onSaved?: (endpoint: EndpointName, remember: boolean) => void): void {
  const endpoint = OAuth2.savedEndpoint();
  const configured = OAuth2.isConfigured(endpoint);
  const body = `<div class="hint-box">QuickEdit will open openstreetmap.org so you can approve access. It only asks to read your profile and modify map data. Your password is never shared with QuickEdit.</div>
    <label for="oauthEndpoint">OSM server</label>
    <select id="oauthEndpoint"><option value="production" ${endpoint === 'production' ? 'selected' : ''}>openstreetmap.org (live map)</option><option value="development" ${endpoint === 'development' ? 'selected' : ''}>master.apis.dev.openstreetmap.org (practice server)</option></select>
    <label for="oauthRedirect">Redirect URI</label><input id="oauthRedirect" type="text" readonly value="${escapeHtml(redirectUri)}" />
    <label class="checkrow"><input id="oauthRemember" type="checkbox" ${OAuth2.savedRemember() ? 'checked' : ''} /> Remember me on this device</label>
    <div id="authError" class="error-text" ${configured ? 'hidden' : ''}>${configured ? '' : 'Sign-in is not configured for this deployment. Ask the site maintainer to register an OpenStreetMap OAuth 2.0 application and configure its client ID.'}</div>`;

  const save = (card: HTMLElement): { endpoint: EndpointName; remember: boolean } => {
    const endpointValue = card.querySelector<HTMLSelectElement>('#oauthEndpoint')!.value as EndpointName;
    const remember = card.querySelector<HTMLInputElement>('#oauthRemember')!.checked;
    OAuth2.saveEndpoint(endpointValue);
    OAuth2.saveRemember(remember);
    onSaved?.(endpointValue, remember);
    return { endpoint: endpointValue, remember };
  };

  openModal({
    title: 'Sign in with OpenStreetMap',
    bodyHtml: body,
    actions: [
      { label: 'Cancel' },
      {
        label: 'Continue to OpenStreetMap',
        kind: 'primary',
        onClick: async (close, card) => {
          const error = card.querySelector<HTMLElement>('#authError')!;
          error.hidden = true;
          try {
            const { endpoint: selected, remember } = save(card);
            await new OAuth2(OAuth2.builtInClientId(selected), redirectUri, selected, remember).startLogin();
            close();
          } catch (reason) {
            error.textContent = oauthErrorMessage(reason);
            error.hidden = false;
          }
        },
      },
    ],
    onOpen: (card) => {
      const selector = card.querySelector<HTMLSelectElement>('#oauthEndpoint')!;
      const error = card.querySelector<HTMLElement>('#authError')!;
      const updateConfiguration = (): void => {
        const configuredForEndpoint = OAuth2.isConfigured(selector.value as EndpointName);
        error.hidden = configuredForEndpoint;
        error.textContent = configuredForEndpoint
          ? ''
          : 'This OSM server has no registered OAuth client ID in this deployment. Register a separate application for this server and configure its client ID.';
      };
      selector.addEventListener('change', updateConfiguration);
      updateConfiguration();
    },
  });
}

export function showAccount(user: OsmUser | undefined, oauth: OAuth2, onSignOut: () => void): void {
  openModal({
    title: 'OpenStreetMap account',
    description: user ? `Signed in as ${user.displayName}.` : 'You are signed in. Loading your account details…',
    bodyHtml: user
      ? `<div class="hint-box">User #${user.id} · ${user.changesets} changesets. Uploads will be attributed to this account.</div>`
      : '',
    actions: [
      { label: 'Close' },
      {
        label: 'Sign out',
        onClick: (close) => {
          oauth.logout();
          onSignOut();
          close();
        },
      },
    ],
  });
}

export interface UploadDialogOptions {
  changes: Change[];
  imagery: string[];
  defaultComment: string;
  defaultSource: string;
  onSubmit: (tags: Record<string, string>) => Promise<void>;
}

export function showUpload(options: UploadDialogOptions): void {
  const counts = options.changes.reduce(
    (acc, change) => ({ ...acc, [change.action]: acc[change.action] + 1 }),
    { create: 0, update: 0, delete: 0 },
  );
  const body = `<div class="diff-list">${options.changes
    .map(
      (change) => `<div class="diff-row"><span class="pill ${change.action}">${change.action}</span><span>${escapeHtml(displayName(change.element))} <small>#${Math.abs(change.element.id)}</small></span></div>`,
    )
    .join('')}</div>
    <label for="changesetComment">Comment</label>
    <textarea id="changesetComment" maxlength="255" placeholder="What did you map?">${escapeHtml(options.defaultComment)}</textarea>
    <label for="changesetSource">Source</label>
    <input id="changesetSource" type="text" placeholder="survey; Esri World Imagery" value="${escapeHtml(options.defaultSource)}" />
    ${
      options.imagery.length
        ? `<label>Imagery used</label>${options.imagery
            .map(
              (source, index) => `<label class="checkrow"><input type="checkbox" data-imagery="${escapeHtml(source)}" ${index === options.imagery.length - 1 ? 'checked' : ''} /> ${escapeHtml(source)}</label>`,
            )
            .join('')}`
        : ''
    }
    <div id="uploadError" class="error-text" hidden></div>
    <div class="hint-box" style="margin-top:14px">${counts.create} create · ${counts.update} update · ${counts.delete} delete. Upload opens, uploads to and closes one changeset.</div>`;

  openModal({
    title: 'Review & upload changes',
    description: 'Check the diff and describe your work before sending it to OpenStreetMap.',
    bodyHtml: body,
    actions: [
      { label: 'Cancel' },
      {
        label: 'Upload to OSM',
        kind: 'primary',
        onClick: async (close, card) => {
          const button = card.querySelector<HTMLButtonElement>('.qe-btn.primary')!;
          const error = card.querySelector<HTMLElement>('#uploadError')!;
          button.disabled = true;
          button.textContent = 'Uploading…';
          error.hidden = true;
          const comment = card.querySelector<HTMLTextAreaElement>('#changesetComment')!.value.trim();
          const source = card.querySelector<HTMLInputElement>('#changesetSource')!.value.trim();
          const imagery = [...card.querySelectorAll<HTMLInputElement>('[data-imagery]:checked')].map((input) => input.dataset.imagery!);
          const tags: Record<string, string> = { created_by: 'QuickEdit' };
          if (comment) tags.comment = comment;
          if (source) tags.source = source;
          if (imagery.length) tags.imagery_used = imagery.join('; ');
          try {
            await options.onSubmit(tags);
            close();
          } catch (reason) {
            error.textContent = (reason as Error).message || String(reason);
            error.hidden = false;
            button.disabled = false;
            button.textContent = 'Upload to OSM';
          }
        },
      },
    ],
  });
}

export function showUploadSuccess(changesetId: number, url: string, count: number): void {
  openModal({
    title: 'Changes uploaded 🎉',
    description: `${count} object${count === 1 ? '' : 's'} sent in changeset ${changesetId}.`,
    bodyHtml: `<div class="hint-box">Thank you for improving OpenStreetMap! Your local copy is now the new server baseline.</div>`,
    actions: [
      { label: 'Close' },
      { label: 'View changeset', kind: 'primary', onClick: () => { window.open(url, '_blank', 'noopener,noreferrer'); } },
    ],
  });
}

export function showConflict(message: string, onDownload: () => void): void {
  openModal({
    title: 'Upload conflict',
    description: message,
    bodyHtml: `<div class="hint-box">Someone edited one of these objects while you were working. Download the latest version, review the differences and re-apply your changes before uploading again. QuickEdit never overwrites another mapper blindly.</div>`,
    actions: [
      { label: 'Keep my local work' },
      { label: 'Download latest data', kind: 'primary', onClick: (close) => { close(); onDownload(); } },
    ],
  });
}

export function showError(title: string, message: string): void {
  openModal({
    title,
    bodyHtml: `<div class="error-text" style="white-space:pre-wrap">${escapeHtml(message)}</div>`,
    actions: [{ label: 'Close', kind: 'primary' }],
  });
}

export function showConfirm(title: string, message: string, onConfirm: () => void): void {
  openModal({
    title,
    description: message,
    actions: [
      { label: 'Cancel' },
      { label: 'Continue', kind: 'primary', onClick: (close) => { close(); onConfirm(); } },
    ],
  });
}

export function showAddMember(onAdd: (type: 'node' | 'way' | 'relation', id: number, role: string) => void): void {
  openModal({
    title: 'Add relation member',
    description: 'Enter an object ID to add it to the selected relation.',
    bodyHtml: `<label for="memberType">Type</label><select id="memberType"><option value="node">Node</option><option value="way">Way</option><option value="relation">Relation</option></select>
      <label for="memberId">OSM ID</label><input id="memberId" type="text" placeholder="123456" />
      <label for="memberRole">Role (optional)</label><input id="memberRole" type="text" placeholder="outer, inner, stop…" />
      <div id="memberError" class="error-text" hidden></div>`,
    actions: [
      { label: 'Cancel' },
      {
        label: 'Add member',
        kind: 'primary',
        onClick: (close, card) => {
          const id = Number(card.querySelector<HTMLInputElement>('#memberId')!.value.trim().replace(/^[nwr]/i, ''));
          const error = card.querySelector<HTMLElement>('#memberError')!;
          if (!Number.isInteger(id) || id === 0) {
            error.textContent = 'Enter a valid positive OSM ID.';
            error.hidden = false;
            return;
          }
          const type = card.querySelector<HTMLSelectElement>('#memberType')!.value as 'node' | 'way' | 'relation';
          const role = card.querySelector<HTMLInputElement>('#memberRole')!.value.trim();
          close();
          onAdd(type, id, role);
        },
      },
    ],
  });
}

export function showBatchTag(count: number, onApply: (key: string, value: string) => void): void {
  openModal({
    title: `Edit tags on ${count} objects`,
    description: 'Sets one tag on every selected object as a single undoable step. Leave the value empty to remove the tag.',
    bodyHtml: `<label for="batchKey">Tag key</label><input id="batchKey" type="text" placeholder="surface" autocomplete="off" />
      <label for="batchValue">Value</label><input id="batchValue" type="text" placeholder="asphalt" autocomplete="off" />
      <div id="batchError" class="error-text" hidden></div>`,
    actions: [
      { label: 'Cancel' },
      {
        label: `Apply to ${count}`,
        kind: 'primary',
        onClick: (close, card) => {
          const key = card.querySelector<HTMLInputElement>('#batchKey')!.value.trim();
          const value = card.querySelector<HTMLInputElement>('#batchValue')!.value.trim();
          const error = card.querySelector<HTMLElement>('#batchError')!;
          if (!key || /\s/.test(key)) {
            error.textContent = 'Enter a tag key without spaces.';
            error.hidden = false;
            return;
          }
          close();
          onApply(key, value);
        },
      },
    ],
  });
}

export const serverLabel = (endpoint: EndpointName): string => endpoints[endpoint].name;
