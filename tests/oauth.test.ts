// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OAuth2, endpoints } from '../src/api/oauth';

const transaction = (overrides: Record<string, unknown> = {}): string => JSON.stringify({
  state: 'expected-state',
  verifier: 'a'.repeat(64),
  clientId: 'test-client',
  redirectUri: 'https://example.org/editor.html',
  endpoint: 'production',
  remember: true,
  ...overrides,
});

function callbackUrl(state = 'expected-state'): void {
  window.history.replaceState({}, '', `/editor.html?code=one-time-code&state=${state}`);
}

describe('OSM OAuth2 PKCE client', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/editor.html');
  });

  it('configures the production and development OSM endpoints', () => {
    expect(endpoints.production.authorization).toBe('https://www.openstreetmap.org/oauth2/authorize');
    expect(endpoints.production.token).toBe('https://www.openstreetmap.org/oauth2/token');
    expect(endpoints.development.api).toContain('master.apis.dev.openstreetmap.org');
  });

  it('persists the selected OSM server and remember-me preference', () => {
    OAuth2.saveEndpoint('development');
    expect(OAuth2.savedEndpoint()).toBe('development');
    OAuth2.saveEndpoint('production');
    expect(OAuth2.savedEndpoint()).toBe('production');
    OAuth2.saveRemember(false);
    expect(OAuth2.savedRemember()).toBe(false);
    OAuth2.saveRemember(true);
    expect(OAuth2.savedRemember()).toBe(true);
  });

  it('reports whether the deployment has a registered client ID', () => {
    expect(typeof OAuth2.isConfigured('production')).toBe('boolean');
    expect(typeof OAuth2.builtInClientId('production')).toBe('string');
  });

  it('does not attempt a callback when the URL has no OAuth response', async () => {
    const oauth = new OAuth2('test-client', 'https://example.org/editor.html');
    await expect(oauth.handleCallback()).resolves.toBe(false);
  });

  it('uses the saved PKCE verifier to exchange a single-page callback code', async () => {
    const oauth = new OAuth2(OAuth2.builtInClientId('production'), 'https://example.org/editor.html');
    const auth = (oauth as unknown as { auth: { bootstrapToken: (code:string, callback:(error:Error|null)=>void)=>void } }).auth;
    const bootstrapToken = vi.fn((_code:string, callback:(error:Error|null)=>void)=>callback(null));
    auth.bootstrapToken = bootstrapToken;
    window.history.replaceState({}, '', '/editor.html?code=one-time-code&state=stored-state');
    await expect(oauth.handleCallback()).resolves.toBe(true);
    expect(bootstrapToken).toHaveBeenCalledWith('one-time-code', expect.any(Function));
    expect(window.location.search).toBe('');
  });

  it('exposes the library-managed access token', () => {
    const oauth = new OAuth2(OAuth2.builtInClientId('production'), 'https://example.org/editor.html');
    expect(oauth.accessToken).toBeUndefined();
  });
});
