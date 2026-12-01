// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { OAuth2, endpoints } from '../src/api/oauth';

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

  it('exposes the library-managed access token', () => {
    const oauth = new OAuth2(OAuth2.builtInClientId('production'), 'https://example.org/editor.html');
    expect(oauth.accessToken).toBeUndefined();
  });
});
