// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OAuth2, endpoints, oauthErrorMessage } from '../src/api/oauth';

describe('OSM OAuth2 wrapper', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('configures the production and development OSM endpoints', () => {
    expect(endpoints.production.authorization).toBe('https://www.openstreetmap.org/oauth2/authorize');
    expect(endpoints.production.token).toBe('https://www.openstreetmap.org/oauth2/token');
    expect(endpoints.development.api).toContain('master.apis.dev.openstreetmap.org');
  });

  it('persists the selected OSM server', () => {
    OAuth2.saveEndpoint('development');
    expect(OAuth2.savedEndpoint()).toBe('development');
    OAuth2.saveEndpoint('production');
    expect(OAuth2.savedEndpoint()).toBe('production');
  });

  it('reports whether the deployment has a registered client ID', () => {
    expect(typeof OAuth2.isConfigured('production')).toBe('boolean');
    expect(typeof OAuth2.builtInClientId('production')).toBe('string');
  });

  it('does not attempt a callback when the URL has no OAuth response', async () => {
    const oauth = new OAuth2(OAuth2.builtInClientId('production'), 'https://example.org/editor.html');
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

  it('turns XMLHttpRequest failures into actionable sign-in diagnostics', () => {
    expect(oauthErrorMessage({ status: 400, statusText: 'Bad Request', responseText: '{"error":"invalid_grant"}' }))
      .toContain('OpenStreetMap sign-in failed (400 Bad Request). invalid_grant');
    expect(oauthErrorMessage({ status: 0, statusText: '', responseText: '' }))
      .toContain('Could not reach the OpenStreetMap token service');
  });

  it('exposes the library-managed access token', () => {
    const oauth = new OAuth2(OAuth2.builtInClientId('production'), 'https://example.org/editor.html');
    expect(oauth.accessToken).toBeUndefined();
  });
});
