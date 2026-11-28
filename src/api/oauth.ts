/**
 * OSM OAuth 2.0 with PKCE (S256). No client secret is used or stored.
 * Tokens live in sessionStorage by default; "remember me" opts into localStorage.
 *
 * Sign-in works out of the box: the QuickEdit client ID is injected at build
 * time (see src/config.ts). A custom client ID can still be supplied from the
 * "Advanced" section of the sign-in dialog, e.g. for self-hosted deployments.
 */
import { config } from '../config';

export type EndpointName = 'production' | 'development';

export interface OAuthEndpoints {
  name: string;
  authorization: string;
  token: string;
  api: string;
}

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

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  scope: string;
}

export interface OAuthUser {
  id: number;
  displayName: string;
  changesets?: number;
}

interface StoredFlow {
  state: string;
  verifier: string;
  endpoint: EndpointName;
  redirectUri: string;
  at: number;
}

const TOKEN_KEY = 'quickedit.oauth.token';
const FLOW_KEY = 'quickedit.oauth.flow';
const CLIENT_KEY = 'quickedit.oauth.clientId';
const ENDPOINT_KEY = 'quickedit.oauth.endpoint';
const REMEMBER_KEY = 'quickedit.oauth.remember';

const randomString = (length = 32): string => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
};

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

function storageFor(remember: boolean): Storage {
  return remember ? localStorage : sessionStorage;
}

export class OAuth2 {
  private tokenSet: TokenSet | null = null;
  private listeners = new Set<() => void>();

  constructor(
    readonly clientId: string,
    readonly redirectUri: string,
    readonly endpoint: EndpointName = 'production',
  ) {
    this.tokenSet = this.loadToken();
  }

  get config(): OAuthEndpoints {
    return endpoints[this.endpoint];
  }

  get token(): TokenSet | null {
    if (!this.tokenSet) return null;
    if (this.tokenSet.expiresAt > 0 && this.tokenSet.expiresAt < Date.now() + 30_000) return null;
    return this.tokenSet;
  }

  get accessToken(): string | undefined {
    return this.token?.accessToken;
  }

  /** A client ID the user typed into the Advanced section, if any. */
  static savedClientId(): string {
    return localStorage.getItem(CLIENT_KEY) ?? '';
  }

  static saveClientId(clientId: string): void {
    const value = clientId.trim();
    if (value) localStorage.setItem(CLIENT_KEY, value);
    else localStorage.removeItem(CLIENT_KEY);
  }

  /** The client ID compiled into this build for a server (may be empty). */
  static builtInClientId(endpoint: EndpointName): string {
    return endpoint === 'development' ? config.osmDevClientId : config.osmClientId;
  }

  /** User override first, then the built-in ID. Empty means sign-in is not configured. */
  static clientIdFor(endpoint: EndpointName): string {
    return OAuth2.savedClientId() || OAuth2.builtInClientId(endpoint);
  }

  static isConfigured(endpoint: EndpointName = OAuth2.savedEndpoint()): boolean {
    return OAuth2.clientIdFor(endpoint) !== '';
  }

  static savedEndpoint(): EndpointName {
    return localStorage.getItem(ENDPOINT_KEY) === 'development' ? 'development' : 'production';
  }

  static saveEndpoint(endpoint: EndpointName): void {
    localStorage.setItem(ENDPOINT_KEY, endpoint);
  }

  static remembered(): boolean {
    return localStorage.getItem(REMEMBER_KEY) === 'true';
  }

  static setRemembered(value: boolean): void {
    localStorage.setItem(REMEMBER_KEY, String(value));
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  /** Redirect the browser to OSM's authorization page. */
  async startLogin(): Promise<void> {
    if (!this.clientId) throw new Error(
        'Sign-in is not configured in this build. Open Advanced options and enter an OSM OAuth 2.0 client ID, or ask the site maintainer to set OSM_CLIENT_ID.',
      );
    const verifier = randomString(48);
    const state = randomString(24);
    sessionStorage.setItem(
      FLOW_KEY,
      JSON.stringify({ state, verifier, endpoint: this.endpoint, redirectUri: this.redirectUri, at: Date.now() } satisfies StoredFlow),
    );
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      scope: 'read write_api',
      state,
      code_challenge: await sha256(verifier),
      code_challenge_method: 'S256',
    });
    window.location.assign(`${this.config.authorization}?${params}`);
  }

  /** Exchange the ?code in the current URL for tokens. Safe to call on every load. */
  async handleCallback(): Promise<TokenSet | null> {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    const error = url.searchParams.get('error');
    const rawFlow = sessionStorage.getItem(FLOW_KEY);
    if (!code && !error) return this.token;
    if (!rawFlow) throw new Error('OAuth flow expired. Please try signing in again.');
    const flow = JSON.parse(rawFlow) as StoredFlow;
    sessionStorage.removeItem(FLOW_KEY);
    const returnedState = url.searchParams.get('state');
    if (returnedState !== flow.state) throw new Error('OAuth state mismatch — possible forged callback. Please try again.');
    // Remove OAuth params from history so a refresh cannot replay the code.
    url.searchParams.delete('code');
    url.searchParams.delete('state');
    url.searchParams.delete('error');
    window.history.replaceState({}, '', url.toString());

    if (error) throw new Error(`OSM authorization was denied: ${error}`);
    return this.exchangeCode(code!, flow.verifier, flow.redirectUri, flow.endpoint);
  }

  private async exchangeCode(
    code: string,
    verifier: string,
    redirectUri: string,
    endpointName: EndpointName,
  ): Promise<TokenSet> {
    const response = await fetch(endpoints[endpointName].token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: this.clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
    });
    if (!response.ok) throw new Error(`OAuth token exchange failed (${response.status}): ${await response.text()}`);
    const data = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    const tokens: TokenSet = {
      accessToken: data.access_token,
      ...(data.refresh_token ? { refreshToken: data.refresh_token } : {}),
      expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : 0,
      scope: data.scope ?? 'read write_api',
    };
    this.setToken(tokens);
    return tokens;
  }

  async refresh(): Promise<TokenSet | null> {
    const current = this.tokenSet;
    if (!current?.refreshToken) return null;
    const response = await fetch(this.config.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: current.refreshToken,
        client_id: this.clientId,
        scope: current.scope,
      }),
    });
    if (!response.ok) {
      this.logout();
      throw new Error(`Token refresh failed (${response.status}). Please sign in again.`);
    }
    const data = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };
    const tokens: TokenSet = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? current.refreshToken,
      expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : 0,
      scope: current.scope,
    };
    this.setToken(tokens);
    return tokens;
  }

  private setToken(tokens: TokenSet): void {
    this.tokenSet = tokens;
    const store = storageFor(OAuth2.remembered());
    store.setItem(TOKEN_KEY, JSON.stringify(tokens));
    // Clear the other store if the user changed the "remember me" choice.
    const other = storageFor(!OAuth2.remembered());
    other.removeItem(TOKEN_KEY);
    this.emit();
  }

  private loadToken(): TokenSet | null {
    const remember = OAuth2.remembered();
    const raw = storageFor(remember).getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as TokenSet;
    } catch {
      return null;
    }
  }

  logout(): void {
    this.tokenSet = null;
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(FLOW_KEY);
    this.emit();
  }
}
