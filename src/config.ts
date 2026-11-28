/**
 * Build-time configuration. Values are injected by Vite from `VITE_*`
 * environment variables (see `.env.example` and `.github/workflows/pages.yml`).
 *
 * An OAuth 2.0 *client ID* is a public identifier, not a secret: PKCE
 * applications have no client secret and the ID is visible in every
 * authorization URL. Keeping it in a GitHub secret simply keeps it out of the
 * source tree so forks can register their own application.
 */
const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export const config = {
  /** Client ID of the QuickEdit OAuth application on openstreetmap.org. */
  osmClientId: clean(import.meta.env.VITE_OSM_CLIENT_ID),
  /** Optional client ID registered on master.apis.dev.openstreetmap.org. */
  osmDevClientId: clean(import.meta.env.VITE_OSM_DEV_CLIENT_ID),
  /**
   * Exact redirect URI registered with OSM. Defaults to the editor page the user
   * is on, which is correct for a single stable deployment such as GitHub Pages.
   */
  redirectUri: clean(import.meta.env.VITE_OAUTH_REDIRECT_URI),
  /** Public URL of the project, used for links in the UI. */
  repoUrl: clean(import.meta.env.VITE_REPO_URL) || 'https://github.com/reality-prod/OSM-QuickEdit',
} as const;

export function resolveRedirectUri(href: string): string {
  return config.redirectUri || href.split(/[?#]/)[0];
}
