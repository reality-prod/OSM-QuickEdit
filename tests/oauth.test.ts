// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { OAuth2, endpoints } from '../src/api/oauth';

describe('OAuth2', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('uses the documented OSM endpoints and scopes', () => {
    expect(endpoints.production.authorization).toBe('https://www.openstreetmap.org/oauth2/authorize');
    expect(endpoints.production.token).toBe('https://www.openstreetmap.org/oauth2/token');
    expect(endpoints.development.api).toContain('master.apis.dev.openstreetmap.org');
  });

  it('persists client settings and tokens in the chosen storage', () => {
    OAuth2.saveClientId('client-123');
    OAuth2.saveEndpoint('development');
    OAuth2.setRemembered(true);
    const oauth = new OAuth2(OAuth2.savedClientId(), 'https://example.org/editor.html', OAuth2.savedEndpoint());
    expect(oauth.clientId).toBe('client-123');
    expect(oauth.endpoint).toBe('development');
    expect(oauth.accessToken).toBeUndefined();

    localStorage.setItem('quickedit.oauth.token', JSON.stringify({
      accessToken: 'secret',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 60_000,
      scope: 'read write_api',
    }));
    const remembered = new OAuth2('client-123', 'https://example.org/editor.html');
    expect(remembered.accessToken).toBe('secret');
    remembered.logout();
    expect(localStorage.getItem('quickedit.oauth.token')).toBeNull();
  });

  it('lets a custom client ID override the built-in one and falls back when cleared', () => {
    expect(OAuth2.savedClientId()).toBe('');
    OAuth2.saveClientId('  custom-id  ');
    expect(OAuth2.clientIdFor('production')).toBe('custom-id');
    OAuth2.saveClientId('');
    expect(OAuth2.savedClientId()).toBe('');
    expect(OAuth2.clientIdFor('production')).toBe(OAuth2.builtInClientId('production'));
  });

  it('explains how to fix sign-in when no client ID is configured', async () => {
    const oauth = new OAuth2('', 'https://example.org/editor.html');
    await expect(oauth.startLogin()).rejects.toThrow(/OSM_CLIENT_ID/);
  });

  it('returns the existing token when there is no callback code', async () => {
    const oauth = new OAuth2('client', 'https://example.org/editor.html');
    await expect(oauth.handleCallback()).resolves.toBeNull();
  });
});
