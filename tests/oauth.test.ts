// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OAuth2, endpoints, oauthErrorMessage } from '../src/api/oauth';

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

  it('exchanges the callback code using the saved PKCE verifier and stores the token', async () => {
    sessionStorage.setItem('quickedit.oauth.transaction.expected-state', transaction());
    callbackUrl();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ access_token: 'issued-token', token_type: 'Bearer' }),
    } as Response);
    const oauth = new OAuth2('test-client', 'https://example.org/editor.html', 'production', true, fetchMock);

    await expect(oauth.handleCallback()).resolves.toBe(true);

    expect(fetchMock).toHaveBeenCalledWith(endpoints.production.token, expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'Content-Type': 'application/x-www-form-urlencoded' }),
    }));
    const body = new URLSearchParams(fetchMock.mock.calls[0][1]?.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('one-time-code');
    expect(body.get('client_id')).toBe('test-client');
    expect(body.get('redirect_uri')).toBe('https://example.org/editor.html');
    expect(body.get('code_verifier')).toBe('a'.repeat(64));
    expect(oauth.accessToken).toBe('issued-token');
    expect(sessionStorage.getItem('quickedit.oauth.transaction.expected-state')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('keeps a non-remembered token in session storage only', async () => {
    sessionStorage.setItem('quickedit.oauth.transaction.expected-state', transaction({ remember: false }));
    callbackUrl();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ access_token: 'temporary-token' }),
    } as Response);
    const oauth = new OAuth2('test-client', 'https://example.org/editor.html', 'production', false, fetchMock);

    await oauth.handleCallback();

    expect(localStorage.getItem('quickedit.oauth.token.production')).toBeNull();
    expect(sessionStorage.getItem('quickedit.oauth.token.production')).toBe('temporary-token');
    expect(oauth.accessToken).toBe('temporary-token');
  });

  it('rejects a callback with a mismatched state without contacting the token endpoint', async () => {
    sessionStorage.setItem('quickedit.oauth.transaction.expected-state', transaction({ state: 'wrong-state' }));
    callbackUrl();
    const fetchMock = vi.fn<typeof fetch>();
    const oauth = new OAuth2('test-client', 'https://example.org/editor.html', 'production', true, fetchMock);

    await expect(oauth.handleCallback()).rejects.toThrow(/state mismatch/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports authorization denial and removes callback parameters', async () => {
    window.history.replaceState({}, '', '/editor.html?error=access_denied&error_description=User%20denied');
    const oauth = new OAuth2('test-client', 'https://example.org/editor.html');

    await expect(oauth.handleCallback()).rejects.toThrow('OpenStreetMap authorization was denied: User denied');
    expect(window.location.search).toBe('');
  });

  it('reports a missing PKCE transaction rather than exchanging an unverified code', async () => {
    callbackUrl();
    const oauth = new OAuth2('test-client', 'https://example.org/editor.html');
    await expect(oauth.handleCallback()).rejects.toThrow(/session expired/i);
  });

  it('surfaces token endpoint errors with their OAuth description', async () => {
    sessionStorage.setItem('quickedit.oauth.transaction.expected-state', transaction());
    callbackUrl();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      json: async () => ({ error: 'invalid_grant', error_description: 'Authorization code expired' }),
    } as Response);
    const oauth = new OAuth2('test-client', 'https://example.org/editor.html', 'production', true, fetchMock);

    await expect(oauth.handleCallback()).rejects.toThrow('OpenStreetMap sign-in failed (400). Authorization code expired');
    expect(oauth.accessToken).toBeUndefined();
  });

  it('turns XMLHttpRequest failures into actionable sign-in diagnostics', () => {
    expect(oauthErrorMessage({ status: 400, statusText: 'Bad Request', responseText: '{"error":"invalid_grant"}' }))
      .toContain('OpenStreetMap sign-in failed (400 Bad Request). invalid_grant');
    expect(oauthErrorMessage({ status: 0, statusText: '', responseText: '' }))
      .toContain('Could not reach the OpenStreetMap token service');
    expect(oauthErrorMessage({ readyState: 4 })).not.toBe('[object XMLHttpRequest]');
  });

  it('exposes and clears the persisted access token', () => {
    localStorage.setItem('quickedit.oauth.token.production', 'existing-token');
    const oauth = new OAuth2('test-client', 'https://example.org/editor.html');
    expect(oauth.accessToken).toBe('existing-token');
    oauth.logout();
    expect(oauth.accessToken).toBeUndefined();
  });
});
