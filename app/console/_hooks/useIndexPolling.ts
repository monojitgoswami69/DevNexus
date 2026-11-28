import React, { useCallback, useEffect, useRef } from 'react';
import { isJobPayload } from '@/lib/jobContract';
import { isRepoItem, type RepoItem } from '@/app/console/types';
import { mapStatus } from '@/app/console/workspace';
import { errorText } from '@/lib/wire';

export function useIndexPolling(setRepos: React.Dispatch<React.SetStateAction<RepoItem[]>>, triggerToast: (msg: string) => void) {
  const pollIntervals = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  const pending = useRef(new Map<string, AbortController>());

  useEffect(() => {
    const intervals = pollIntervals.current;
    const starts = pending.current;
    return () => {
      for (const interval of intervals.values()) clearInterval(interval);
      intervals.clear();
      for (const controller of starts.values()) controller.abort();
      starts.clear();
    };
  }, []);

  const watchIndexingJob = useCallback((repoId: string, jobId: string) => {
    const prior = pollIntervals.current.get(repoId);
    if (prior) clearInterval(prior);
    let failures = 0;
    let inFlight = false;
    const poll = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      const isCurrent = () => pollIntervals.current.get(repoId) === poll;
      const stop = () => {
        clearInterval(poll);
        pollIntervals.current.delete(repoId);
      };
      try {
        const query = new URLSearchParams({ job_id: jobId, index_id: repoId, view: 'status' });
        const response = await fetch(`/api/analyze?${query}`, { signal: AbortSignal.timeout(20_000) });
        if (!isCurrent()) return;
        if (response.status === 409) {
          stop();
          // Another tab started a newer run. Restore its persisted job and watch that one.
          const listing = await fetch('/api/indexes', { signal: AbortSignal.timeout(10_000) });
          const rows: unknown = listing.ok ? await listing.json() : null;
          if (!Array.isArray(rows) || pollIntervals.current.has(repoId)) return;
          const row = rows.filter(isRepoItem).find(item => item.id === repoId);
          if (!row) return;
          setRepos(prev => prev.map(repo => repo.id === row.id ? row : repo));
          if (row.jobId && row.jobId !== jobId) watchIndexingJob(repoId, row.jobId);
          return;
        }
        if (!response.ok) throw new Error('Polling unavailable');
        const job: unknown = await response.json();
        if (!isCurrent()) return;
        if (!isJobPayload(job) || job.job_id !== jobId) throw new Error('Invalid analysis poll response');
        failures = 0;
        const { status } = mapStatus(job.status);
        let patch: Partial<RepoItem> = { status, hasGraph: Boolean(job.graph_available), errorMessage: undefined };

        if (job.status === 'completed') {
          stop();
          const coverage = job.enrichment;
          triggerToast(coverage && (coverage.failed || coverage.reason)
            ? `Graph ready. AI analyzed ${coverage.analyzed} of ${coverage.total} nodes.`
            : 'Indexing complete. Repository is ready.');
          const nodeCount = job.summary?.total_components ?? job.nodes?.length ?? 0;
          patch = {
            ...patch, progress: 100, jobId: undefined, hasGraph: true, lastIndexed: 'Just now',
            nodesCount: `${nodeCount} Nodes • ${job.summary?.functions ?? 0} Functions`,
          };
        } else if (job.status === 'failed' || job.status === 'cancelled') {
          stop();
          patch = { ...patch, progress: 0, jobId: undefined, errorMessage: job.error || 'Indexing did not finish.' };
        } else {
          let nodesCount = 'Reading repository…';
          if (job.status === 'graph_built') nodesCount = `${job.summary?.total_components ?? 0} nodes parsed`;
          if (job.status === 'enriching_commits') nodesCount = `${job.commitsProcessed ?? 0} commits fetched`;
          if (job.status === 'analyzing') nodesCount = `${job.nodesAnalyzed ?? 0}/${job.summary?.total_components ?? 0} nodes analyzed`;
          patch = { ...patch, progress: Math.max(15, Math.round((job.progress?.fraction ?? 0) * 100)), nodesCount };
        }
        setRepos(prev => prev.map(repo => repo.id === repoId && repo.jobId === jobId ? { ...repo, ...patch } : repo));
      } catch {
        if (!isCurrent() || ++failures !== 5) return;
        setRepos(prev => prev.map(repo => repo.id === repoId && repo.jobId === jobId ? {
          ...repo, errorMessage: 'Analysis status is temporarily unavailable. Retrying.',
        } : repo));
      } finally {
        inFlight = false;
      }
    }, 2000);
    pollIntervals.current.set(repoId, poll);
  }, [setRepos, triggerToast]);

  async function startIndexingPipeline(repoId: string, repoUrl: string) {
    const prior = pollIntervals.current.get(repoId);
    if (prior) clearInterval(prior);
    pollIntervals.current.delete(repoId);
    pending.current.get(repoId)?.abort();
    const controller = new AbortController();
    pending.current.set(repoId, controller);
    try {
      const local = repoUrl.startsWith('/') || repoUrl.startsWith('~/');
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(local ? { local_path: repoUrl, index_id: repoId } : { repo_url: repoUrl, index_id: repoId }),
        signal: controller.signal,
      });
      const payload: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(errorText(payload, 'Failed to start indexing'));
      if (!isJobPayload(payload)) throw new Error('Invalid analysis start response');
      setRepos(prev => prev.map(repo => repo.id === repoId ? { ...repo, jobId: payload.job_id } : repo));
      watchIndexingJob(repoId, payload.job_id);
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : 'Failed to connect to backend';
      setRepos(prev => prev.map(repo => repo.id === repoId ? {
        ...repo, status: 'Failed', progress: 0, jobId: undefined, errorMessage: message,
      } : repo));
      triggerToast(`Indexing could not start. ${message}`);
    } finally {
      if (pending.current.get(repoId) === controller) pending.current.delete(repoId);
    }
  }
  return { pollIntervals, startIndexingPipeline, watchIndexingJob };
}
