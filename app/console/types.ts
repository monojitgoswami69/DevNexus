import { isRecord } from '@/lib/wire';

export interface GitHubRepoItem {
  name: string;
  url: string;
  private: boolean;
  language: string | null;
  stars: number;
}

export interface RepoItem {
  id: string;
  name: string;
  url: string;
  lastIndexed: string;
  nodesCount: string;
  visibility: 'Public' | 'Private';
  status: 'Ready' | 'Queued' | 'Parsing' | 'Analyzing' | 'Failed';
  stageLabel?: string;
  progress?: number;
  errorMessage?: string | undefined;
  jobId?: string | undefined;
  isDemoRepo?: boolean;
  hasGraph?: boolean;
  shareCode: string;
  isOwner?: boolean;
}

export function isRepoItem(v: unknown): v is RepoItem {
  return isRecord(v) && ['id', 'name', 'url', 'lastIndexed', 'nodesCount', 'shareCode'].every(k => typeof v[k] === 'string') &&
    (v.visibility === 'Private' || v.visibility === 'Public') && typeof v.status === 'string' &&
    ['Ready', 'Queued', 'Parsing', 'Analyzing', 'Failed'].includes(v.status) &&
    (v.progress === undefined || (typeof v.progress === 'number' && Number.isFinite(v.progress))) &&
    (v.errorMessage === undefined || typeof v.errorMessage === 'string') && (v.jobId === undefined || typeof v.jobId === 'string') &&
    (v.isOwner === undefined || typeof v.isOwner === 'boolean') && (v.isDemoRepo === undefined || typeof v.isDemoRepo === 'boolean');
}

export function isGitHubRepo(v: unknown): v is GitHubRepoItem {
  return isRecord(v) && typeof v.name === 'string' && typeof v.url === 'string' && typeof v.private === 'boolean' &&
    (v.language === null || typeof v.language === 'string') && typeof v.stars === 'number';
}
