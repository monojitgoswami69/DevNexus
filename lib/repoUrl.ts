/**
 * GitHub repository URL validation for the frontend boundary.
 *
 * `POST /api/indexes` previously accepted any non-empty string as `repoUrl`,
 * so junk rows (and non-GitHub URLs) landed in the database and only failed
 * later, at analysis time. This mirrors the backend's `parseGithubUrl` rules:
 * exactly owner/repo after the host, with a restricted character set so no
 * shell metacharacters ever reach a URL field.
 */

export interface RepoRef {
  owner: string;
  repo: string;
}

export function parseGithubRepoUrl(url: string): RepoRef | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (trimmed.length < 10 || trimmed.length > 300) return null;
  const cleaned = trimmed.replace(/\.git$/, '').replace(/\/+$/, '');
  const path = cleaned
    .replace(/^git@github\.com:/i, '')
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '');
  if (path === cleaned && !/^github\.com\//i.test(cleaned) && !/^www\.github\.com\//i.test(cleaned)) return null;
  const match = path.match(/^([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_][A-Za-z0-9_.-]{0,199})$/);
  if (!match?.[1] || !match[2]) return null;
  return { owner: match[1], repo: match[2] };
}

/**
 * A repository input is either a GitHub URL or an absolute local directory
 * path (native analysis). Local paths must be absolute so a bare word can
 * never be mistaken for a traversal target.
 */
export type RepoInput =
  | { kind: 'github'; ref: RepoRef; url: string }
  | { kind: 'local'; path: string };

export function parseRepoInput(input: string): RepoInput | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') || trimmed.startsWith('~/')) {
    // Local path — normalise ~/ expansion; final validation happens in the
    // backend (realpath, is-directory) which is the authoritative gate.
    if (trimmed.length > 1024) return null;
    return { kind: 'local', path: trimmed };
  }
  const ref = parseGithubRepoUrl(trimmed);
  if (!ref) return null;
  return { kind: 'github', ref, url: `https://github.com/${ref.owner}/${ref.repo}` };
}
