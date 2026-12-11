/**
 * OpenStreetMap OAuth 2.0 Authorization Code flow with PKCE.
 * QuickEdit is a public browser client and never contains a client secret.
 */
import { config } from '../config';

export type EndpointName = 'production' | 'development';
export interface OAuthEndpoints { name: string; authorization: string; token: string; api: string; }

export const endpoints: Record<EndpointName, OAuthEndpoints> = {
  production: {
    name: 'OpenStreetMap',
    authorization: 'https://www.openstreetmap.org/oauth2/authorize',
    token: 'https://www.openstreetmap.org/oauth2/token',
    api: 'https://api.openstreetmap.org/api/0.6',
  },
  development: {
    name: 'OSM development server',
    authorization: 'https://master.apis.dev.openstreetmap.org/oauth2/authorize',
    token: 'https://master.apis.dev.openstreetmap.org/oauth2/token',
    api: 'https://master.apis.dev.openstreetmap.org/api/0.6',
  },
};

interface OAuthTransaction {
  state: string;
  verifier: string;
  clientId: string;
  redirectUri: string;
  endpoint: EndpointName;
  remember: boolean;
}
interface TokenResponse { access_token?: string; error?: string; error_description?: string; }

const TRANSACTION_PREFIX = 'quickedit.oauth.transaction.';
const TOKEN_PREFIX = 'quickedit.oauth.token.';
const REMEMBER_KEY = 'quickedit.oauth.remember';
const SCOPES = 'read_prefs write_api';

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}
function randomToken(bytes = 32): string {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  return base64Url(value);
}
async function createCodeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}
function storageRead(storage: Storage, key: string): string | null {
  try { return storage.getItem(key); } catch { return null; }
}
function storageWrite(storage: Storage, key: string, value: string): void {
  try { storage.setItem(key, value); }
  catch { throw new Error('Your browser blocked site storage. Enable storage for this site and try signing in again.'); }
}
function storageRemove(storage: Storage, key: string): void {
  try { storage.removeItem(key); } catch { /* Storage may be unavailable. */ }
}

/** Convert fetch, JSON, and legacy XMLHttpRequest failures into useful diagnostics. */
export function oauthErrorMessage(reason: unknown): string {
  if (reason instanceof Error && reason.message) return reason.message;
  if (reason && typeof reason === 'object') {
    const xhr = reason as { status?: number; statusText?: string; responseText?: string; message?: string };
    let detail = '';
    if (typeof xhr.responseText === 'string' && xhr.responseText.trim()) {
      try {
        const payload = JSON.parse(xhr.responseText) as TokenResponse & { message?: string };
        detail = payload.error_description || payload.message || payload.error || '';
      } catch { detail = xhr.responseText.trim(); }
    }
    if (typeof xhr.status === 'number') {
      if (xhr.status === 0) return 'Could not reach the OpenStreetMap token service. Check your connection, browser extensions, and network or CORS settings, then try again.';
      const status = [xhr.status, xhr.statusText].filter(Boolean).join(' ');
      return `OpenStreetMap sign-in failed (${status}). ${detail || 'The token service rejected the authorization request.'}`;
    }
    if (detail) return detail;
    if (typeof xhr.message === 'string' && xhr.message) return xhr.message;
    return 'The browser could not complete the OpenStreetMap sign-in request. Check your connection and browser privacy settings, then try again.';
  }
  return typeof reason === 'string' && reason ? reason : 'OpenStreetMap sign-in failed for an unknown reason.';
}

export class OAuth2 {
  private listeners = new Set<() => void>();
  constructor(
    readonly clientId: string,
    readonly redirectUri: string,
    readonly endpoint: EndpointName = 'production',
    readonly remember = OAuth2.savedRemember(),
    private readonly fetchImpl: typeof fetch = fetch.bind(globalThis),
  ) {}

  get config(): OAuthEndpoints { return endpoints[this.endpoint]; }
  get accessToken(): string | undefined {
    const key = TOKEN_PREFIX + this.endpoint;
    return storageRead(localStorage, key) || storageRead(sessionStorage, key) || undefined;
  }
  static builtInClientId(endpoint: EndpointName): string {
    return endpoint === 'development' ? config.osmDevClientId : config.osmClientId;
  }
  static isConfigured(endpoint: EndpointName = OAuth2.savedEndpoint()): boolean {
    return OAuth2.builtInClientId(endpoint) !== '';
  }
  static savedEndpoint(): EndpointName {
    return (storageRead(localStorage, 'quickedit.oauth.endpoint') || storageRead(sessionStorage, 'quickedit.oauth.endpoint')) === 'development'
      ? 'development'
      : 'production';
  }
  static saveEndpoint(endpoint: EndpointName): void {
    try { storageWrite(localStorage, 'quickedit.oauth.endpoint', endpoint); }
    catch { storageWrite(sessionStorage, 'quickedit.oauth.endpoint', endpoint); }
  }
  static savedRemember(): boolean {
    return (storageRead(localStorage, REMEMBER_KEY) || storageRead(sessionStorage, REMEMBER_KEY)) !== 'false';
  }
  static saveRemember(remember: boolean): void {
    try { storageWrite(localStorage, REMEMBER_KEY, String(remember)); }
    catch { storageWrite(sessionStorage, REMEMBER_KEY, String(remember)); }
  }
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private emit(): void { for (const listener of this.listeners) listener(); }

  /** Begin an OAuth 2.0 Authorization Code redirect using PKCE/S256. */
  async startLogin(): Promise<void> {
    if (!globalThis.isSecureContext || !globalThis.crypto?.subtle) {
      throw new Error('OpenStreetMap sign-in requires HTTPS (or http://127.0.0.1 for local development) and browser cryptography support.');
    }
    if (!this.clientId) {
      throw new Error('OpenStreetMap sign-in is not configured for this deployment. The site maintainer must register an OSM OAuth 2.0 application and configure its client ID.');
    }
    const transaction: OAuthTransaction = {
      state: randomToken(),
      verifier: randomToken(48),
      clientId: this.clientId,
      redirectUri: this.redirectUri,
      endpoint: this.endpoint,
      remember: this.remember,
    };
    storageWrite(sessionStorage, TRANSACTION_PREFIX + transaction.state, JSON.stringify(transaction));
    const authorize = new URL(this.config.authorization);
    authorize.search = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      scope: SCOPES,
      state: transaction.state,
      code_challenge: await createCodeChallenge(transaction.verifier),
      code_challenge_method: 'S256',
    }).toString();
    window.location.assign(authorize.toString());
  }

  /** Validate the callback and exchange its one-time code for a bearer token. */
  async handleCallback(): Promise<boolean> {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    const oauthError = url.searchParams.get('error');
    if (!code && !oauthError) return false;
    const cleanUrl = (): void => {
      for (const key of ['code', 'state', 'error', 'error_description']) url.searchParams.delete(key);
      window.history.replaceState(window.history.state, '', url.toString());
    };
    const returnedState = url.searchParams.get('state');
    const transactionKey = returnedState ? TRANSACTION_PREFIX + returnedState : undefined;
    if (oauthError) {
      const description = url.searchParams.get('error_description') || oauthError;
      if (transactionKey) storageRemove(sessionStorage, transactionKey);
      cleanUrl();
      throw new Error(`OpenStreetMap authorization was denied: ${description}`);
    }

    const rawTransaction = transactionKey ? storageRead(sessionStorage, transactionKey) : null;
    if (transactionKey) storageRemove(sessionStorage, transactionKey);
    if (!rawTransaction) {
      cleanUrl();
      throw new Error('The sign-in session expired or was opened in another browser tab. Start sign-in again.');
    }
    let transaction: OAuthTransaction;
    try { transaction = JSON.parse(rawTransaction) as OAuthTransaction; }
    catch {
      cleanUrl();
      throw new Error('The saved sign-in session is invalid. Start sign-in again.');
    }
    if (!transaction.state || !url.searchParams.get('state') || url.searchParams.get('state') !== transaction.state) {
      cleanUrl();
      throw new Error('OpenStreetMap sign-in could not be verified (state mismatch). For your security, start sign-in again.');
    }
    if (transaction.clientId !== this.clientId || transaction.redirectUri !== this.redirectUri || transaction.endpoint !== this.endpoint) {
      cleanUrl();
      throw new Error('The sign-in settings changed before authorization completed. Start sign-in again.');
    }
    if (!code) {
      cleanUrl();
      throw new Error('OpenStreetMap did not return an authorization code. Start sign-in again.');
    }

    try {
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: transaction.redirectUri,
        client_id: transaction.clientId,
        code_verifier: transaction.verifier,
      });
      let response: Response;
      try {
        response = await this.fetchImpl(this.config.token, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        });
      } catch {
        throw new Error('Could not connect to the OpenStreetMap token service. Check your internet connection, browser extensions, and network or CORS settings.');
      }
      const responseData: unknown = await response.json().catch(() => ({}));
      const payload: TokenResponse = responseData && typeof responseData === 'object' ? responseData as TokenResponse : {};
      if (!response.ok) {
        const detail = payload.error_description || payload.error || response.statusText || 'The token service rejected the request.';
        throw new Error(`OpenStreetMap sign-in failed (${response.status}). ${detail}`);
      }
      if (!payload.access_token) throw new Error('OpenStreetMap returned an invalid token response. No access token was included.');

      const key = TOKEN_PREFIX + this.endpoint;
      if (transaction.remember) {
        try { storageWrite(localStorage, key, payload.access_token); }
        catch { storageWrite(sessionStorage, key, payload.access_token); }
        storageRemove(sessionStorage, key);
      } else {
        storageWrite(sessionStorage, key, payload.access_token);
        storageRemove(localStorage, key);
      }
      OAuth2.saveRemember(transaction.remember);
      this.emit();
      return true;
    } finally { cleanUrl(); }
  }

  logout(): void {
    const key = TOKEN_PREFIX + this.endpoint;
    storageRemove(localStorage, key);
    storageRemove(sessionStorage, key);
    this.emit();
  }
}
