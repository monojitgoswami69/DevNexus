import React, { useCallback, useEffect, useRef } from 'react';
import { isJobPayload, type JobPayload } from '@/lib/jobContract';
import { isRepoItem, type RepoItem } from '@/app/console/types';
import { mapStatus } from '@/app/console/workspace';
import { errorText } from '@/lib/wire';

export function useIndexPolling(setRepos: React.Dispatch<React.SetStateAction<RepoItem[]>>, triggerToast: (msg: string) => void) {
  const watchers = useRef(new Map<string, { jobId: string; close: () => void }>());
  const pending = useRef(new Map<string, AbortController>());

  const stopWatching = useCallback((repoId: string) => {
    watchers.current.get(repoId)?.close();
    watchers.current.delete(repoId);
    pending.current.get(repoId)?.abort();
    pending.current.delete(repoId);
  }, []);

  const stopAllWatching = useCallback(() => {
    for (const watcher of watchers.current.values()) watcher.close();
    watchers.current.clear();
    for (const controller of pending.current.values()) controller.abort();
    pending.current.clear();
  }, []);

  useEffect(() => stopAllWatching, [stopAllWatching]);

  const watchIndexingJob = useCallback((repoId: string, jobId: string) => {
    const prior = watchers.current.get(repoId);
    if (prior?.jobId === jobId) return;
    prior?.close();
    const controller = new AbortController();
    const query = new URLSearchParams({ job_id: jobId, index_id: repoId, view: 'status' });
    const stream = new EventSource(`/api/analyze/stream?${query}`);
    let failures = 0;
    let inFlight = false;
    let restoring = false;
    let streaming = false;
    const watcher = { jobId, close: () => {
      stream.close();
      clearInterval(poll);
      controller.abort();
    } };
    const isCurrent = () => watchers.current.get(repoId) === watcher;
    const stop = () => {
      if (!isCurrent()) return;
      watchers.current.delete(repoId);
      watcher.close();
    };
    const restoreSupersedingJob = async () => {
      if (!isCurrent() || restoring) return;
      restoring = true;
      try {
        const listing = await fetch('/api/indexes', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) });
        const rows: unknown = listing.ok ? await listing.json() : null;
        if (!Array.isArray(rows) || !isCurrent()) return;
        const row = rows.filter(isRepoItem).find(item => item.id === repoId);
        if (row?.jobId === jobId) return;
        // Another tab may still be awaiting POST /api/analyze (analysisJobId is null while Queued).
        if (row && row.status === 'Queued' && !row.jobId) return;
        stop();
        if (!row) return;
        setRepos(prev => prev.map(repo => repo.id === row.id && repo.jobId === jobId ? row : repo));
        if (row.jobId) watchIndexingJob(repoId, row.jobId);
      } catch { /* Keep the watcher available to retry. */ }
      finally { restoring = false; }
    };
    const applyJob = (job: JobPayload) => {
      if (!isCurrent()) return;
      failures = 0;
      const { status, label } = mapStatus(job.status);
      let patch: Partial<RepoItem> = { status, stageLabel: label, errorMessage: undefined };
      if (job.graph_available === true) patch.hasGraph = true;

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
        if (job.status === 'analyzing' && job.summary?.total_components) {
          nodesCount = `${job.nodesAnalyzed ?? 0} / ${job.summary.total_components} nodes analyzed`;
        }
        patch = { ...patch, progress: Math.max(15, Math.round((job.progress?.fraction ?? 0) * 100)), nodesCount };
      }
      setRepos(prev => prev.map(repo => repo.id === repoId && repo.jobId === jobId ? { ...repo, ...patch } : repo));
    };
    stream.onerror = () => { streaming = false; };
    stream.addEventListener('job', event => {
      try {
        const job: unknown = JSON.parse(event.data);
        if (!isJobPayload(job) || job.job_id !== jobId) throw new Error('Invalid analysis stream event');
        streaming = true;
        applyJob(job);
      } catch { streaming = false; }
    });
    stream.addEventListener('superseded', () => {
      streaming = false;
      stream.close();
      void restoreSupersedingJob();
    });
    stream.addEventListener('stream_error', event => {
      if (!isCurrent()) return;
      let status = 500;
      let message = 'Indexing did not finish.';
      try {
        const parsed = JSON.parse((event as MessageEvent<string>).data) as { status?: unknown; error?: unknown };
        if (typeof parsed.status === 'number') status = parsed.status;
        if (typeof parsed.error === 'string' && parsed.error) message = parsed.error;
      } catch { /* keep defaults */ }
      if (status === 401 || status === 403 || status === 404 || status === 502) {
        stop();
        if (status === 404 || status === 502) {
          setRepos(prev => prev.map(repo => repo.id === repoId && repo.jobId === jobId ? {
            ...repo, status: 'Failed', stageLabel: 'Failed', progress: 0, jobId: undefined, errorMessage: message,
          } : repo));
        }
      } else {
        streaming = false;
      }
    });
    const poll = setInterval(async () => {
      if (streaming || inFlight) return;
      inFlight = true;
      try {
        const response = await fetch(`/api/analyze?${query}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
        });
        if (!isCurrent() || streaming) return;
        if (response.status === 409) {
          await restoreSupersedingJob();
          return;
        }
        if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 502) {
          const payload: unknown = await response.json().catch(() => null);
          const message = errorText(payload, `Analysis status returned HTTP ${response.status}.`);
          stop();
          if (response.status === 404 || response.status === 502) {
            setRepos(prev => prev.map(repo => repo.id === repoId && repo.jobId === jobId ? {
              ...repo, status: 'Failed', stageLabel: 'Failed', progress: 0, jobId: undefined, errorMessage: message,
            } : repo));
          }
          return;
        }
        if (!response.ok) throw new Error('Polling unavailable');
        const job: unknown = await response.json();
        if (!isJobPayload(job) || job.job_id !== jobId) throw new Error('Invalid analysis poll response');
        if (!streaming) applyJob(job);
      } catch {
        if (!isCurrent() || ++failures !== 5) return;
        setRepos(prev => prev.map(repo => repo.id === repoId && repo.jobId === jobId ? {
          ...repo, errorMessage: 'Analysis status is temporarily unavailable. Retrying.',
        } : repo));
      } finally {
        inFlight = false;
      }
    }, 2000);
    watchers.current.set(repoId, watcher);
  }, [setRepos, triggerToast]);

  async function startIndexingPipeline(repoId: string, repoUrl: string) {
    stopWatching(repoId);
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
        ...repo, status: 'Failed', stageLabel: 'Failed', progress: 0, jobId: undefined, errorMessage: message,
      } : repo));
      triggerToast(`Indexing could not start. ${message}`);
    } finally {
      if (pending.current.get(repoId) === controller) pending.current.delete(repoId);
    }
  }
  return { startIndexingPipeline, watchIndexingJob, stopWatching, stopAllWatching };
}
