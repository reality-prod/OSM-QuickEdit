/**
 * OpenStreetMap OAuth 2.0 authentication, delegated to the osm-auth library.
 * The library owns the PKCE flow, callback validation and token persistence.
 */
import { osmAuth } from 'osm-auth';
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

export interface OAuthUser {
  id: number;
  displayName: string;
  changesets?: number;
}

type OSMAuthClient = InstanceType<typeof osmAuth> & { getAccessToken(): string; bootstrapToken(authCode: string, callback: (error: Error | null) => void): void; };

/** Turn errors from osm-auth into useful, user-facing diagnostics. */
export function oauthErrorMessage(reason: unknown): string {
  if (reason instanceof Error && reason.message) return reason.message;
  if (reason && typeof reason === 'object') {
    const xhr = reason as { status?: number; statusText?: string; responseText?: string };
    const status = typeof xhr.status === 'number' ? xhr.status : undefined;
    let detail = '';
    if (typeof xhr.responseText === 'string' && xhr.responseText.trim()) {
      try {
        const payload = JSON.parse(xhr.responseText) as { error_description?: string; error?: string; message?: string };
        detail = payload.error_description || payload.message || payload.error || '';
      } catch {
        detail = xhr.responseText.trim();
      }
    }
    if (status === 0) {
      return 'Could not reach the OpenStreetMap token service. Check your connection, browser extensions, and any network or CORS blocking, then try signing in again.';
    }
    if (status !== undefined) {
      const statusLabel = [status, xhr.statusText].filter(Boolean).join(' ');
      return `OpenStreetMap sign-in failed (${statusLabel}). ${detail || 'The token service rejected or could not complete the authorization request.'}`;
    }
    if (detail) return detail;
  }
  return typeof reason === 'string' ? reason : 'OpenStreetMap sign-in failed for an unknown reason.';
}

export class OAuth2 {
  private readonly auth: OSMAuthClient;
  private listeners = new Set<() => void>();

  constructor(
    readonly clientId: string,
    readonly redirectUri: string,
    readonly endpoint: EndpointName = 'production',
  ) {
    const server = endpoints[endpoint];
    this.auth = new osmAuth({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'read_prefs write_api',
      singlepage: true,
      url: server.authorization.replace(/\/oauth2\/authorize$/, ''),
      apiUrl: server.api.replace(/\/api\/0\.6\/?$/, ''),
    }) as unknown as OSMAuthClient;
  }

  get config(): OAuthEndpoints {
    return endpoints[this.endpoint];
  }

  get accessToken(): string | undefined {
    return this.auth.getAccessToken() || undefined;
  }

  static builtInClientId(endpoint: EndpointName): string {
    return endpoint === 'development' ? config.osmDevClientId : config.osmClientId;
  }

  static isConfigured(endpoint: EndpointName = OAuth2.savedEndpoint()): boolean {
    return OAuth2.builtInClientId(endpoint) !== '';
  }

  static savedEndpoint(): EndpointName {
    return localStorage.getItem('quickedit.oauth.endpoint') === 'development' ? 'development' : 'production';
  }

  static saveEndpoint(endpoint: EndpointName): void {
    localStorage.setItem('quickedit.oauth.endpoint', endpoint);
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private authenticate(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.auth.authenticate((error: Error | null) => {
        if (error) {
          reject(error);
          return;
        }
        this.emit();
        resolve();
      });
    });
  }

  /** Start the library-managed OAuth 2.0 / PKCE redirect flow. */
  async startLogin(): Promise<void> {
    if (!globalThis.isSecureContext || !globalThis.crypto?.subtle) {
      throw new Error('OpenStreetMap sign-in requires a secure browser context. Use the HTTPS site or http://127.0.0.1 for local development.');
    }
    if (!this.clientId) {
      throw new Error('OpenStreetMap sign-in is not configured for this deployment. The site maintainer must register an OSM OAuth 2.0 application and configure its client ID.');
    }
    await this.authenticate();
  }

  /** Complete a single-page callback. The library validates and exchanges the code. */
  async handleCallback(): Promise<boolean> {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    const error = url.searchParams.get('error');
    if (!code && !error) return false;

    if (error) {
      const description = url.searchParams.get('error_description') || error;
      url.searchParams.delete('error');
      url.searchParams.delete('error_description');
      url.searchParams.delete('state');
      window.history.replaceState({}, '', url.toString());
      throw new Error(`OpenStreetMap authorization was denied: ${description}`);
    }

    if (!code) return false;

    await new Promise<void>((resolve, reject) => {
      this.auth.bootstrapToken(code, (reason: Error | null) => {
        url.searchParams.delete('code'); url.searchParams.delete('state');
        url.searchParams.delete('error'); url.searchParams.delete('error_description');
        window.history.replaceState({}, '', url.toString());
        if (reason) { reject(reason); return; }
        this.emit(); resolve();
      });
    });
    return true;
  }

  logout(): void {
    this.auth.logout();
    this.emit();
  }
}
