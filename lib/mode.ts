/**
 * Runtime mode detection.
 *
 * Cloud mode (default): Neon storage, GitHub OAuth, deployed.
 * Local mode (`DEVGRAPH_LOCAL=1`, set by the `devgraph serve` CLI):
 * file-based storage under ~/.devgraph/, synthetic local session, no
 * sign-in, no external services required.
 */

export function isLocalMode(): boolean {
  return process.env.DEVGRAPH_LOCAL === "1";
}

export interface LocalSessionUser {
  id: string;
  name: string;
  username: string;
  githubId: number;
  email: string | null;
  image: string | null;
  accessToken: string | null;
}

export const LOCAL_USER_ID = "local-user";
// Keep Auth.js's existing credentials callback URL. The console must request
// the provider ID, not its human-readable display name ("Local").
export const LOCAL_PROVIDER_ID = 'credentials';

/** The synthetic session every local-mode request is served with. */
export function localSessionUser(): LocalSessionUser {
  return {
    id: LOCAL_USER_ID,
    name: "Local User",
    username: "local",
    githubId: 0,
    email: null,
    image: null,
    accessToken: null,
  };
}

/** Local data root — overridable for tests via DEVGRAPH_LOCAL_DATA_DIR. */
export function localDataDir(): string {
  const override = process.env.DEVGRAPH_LOCAL_DATA_DIR;
  if (override) return override;
  return `${process.env.HOME ?? process.env.USERPROFILE ?? "."}/.devgraph`;
}
