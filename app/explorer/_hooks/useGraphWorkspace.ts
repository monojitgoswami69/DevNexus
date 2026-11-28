import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { resetGraphData, type GraphData } from '@/lib/graphStore';
import { activateValidatedGraph, refreshValidatedGraph } from '@/lib/graph/state';
import { parseGraphData } from '@/lib/graphValidation';
import { INDEX_GRAPH_STATUS_HEADER, isIndexingStatus } from '@/lib/pipelineStatus';
import { errorText } from '@/lib/wire';
import { readWorkspaceParams } from './workspaceParams';

export function useGraphWorkspace() {
  const searchParams = useSearchParams();
  const { indexId: requestedIndexId, demoRequested, key: workspaceKey } = readWorkspaceParams(searchParams);
  const [isMounted, setIsMounted] = useState(false);
  const [graphVersion, setGraphVersion] = useState(0);
  const [graphLoadError, setGraphLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<GraphData | null>(null);
  const [loadedWorkspaceKey, setLoadedWorkspaceKey] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const graphUrl = requestedIndexId ? `/api/indexes/${encodeURIComponent(requestedIndexId)}/graph` : null;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    setIsMounted(true);
    setLoading(true);
    setGraphLoadError(null);
    setSnapshot(null);
    resetGraphData();
    setGraphVersion(v => v + 1);

    async function readGraph(url: string) {
      const response = await fetch(url, { signal, cache: 'no-store' });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(errorText(payload, 'Unable to open this index.'));
      const graph = parseGraphData(payload);
      if (!graph.nodes.length) throw new Error('This index has no graph data yet.');
      return { graph, status: response.headers.get(INDEX_GRAPH_STATUS_HEADER) };
    }

    function watchForFinalSnapshot(url: string, previous: GraphData) {
      let retryDelay = 2500;
      const schedule = () => {
        if (!signal.aborted) refreshTimer = setTimeout(() => { void check(); }, retryDelay);
      };
      async function check() {
        try {
          const response = await fetch(url, {
            method: 'HEAD',
            cache: 'no-store',
            signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
          });
          if (signal.aborted) return;
          if ([401, 403, 404].includes(response.status)) {
            resetGraphData();
            setSnapshot(null);
            setGraphLoadError('This index is no longer accessible.');
            setGraphVersion(v => v + 1);
            return;
          }
          if (!response.ok) throw new Error('Unable to read index status.');
          const status = response.headers.get(INDEX_GRAPH_STATUS_HEADER);
          if (isIndexingStatus(status)) {
            retryDelay = 2500;
            schedule();
            return;
          }
          if (status !== 'Ready' && status !== 'Failed') return;
          const latest = await readGraph(url);
          if (signal.aborted) return;
          if (!refreshValidatedGraph(latest.graph, previous)) setGraphVersion(v => v + 1);
          setSnapshot(latest.graph);
          if (isIndexingStatus(latest.status)) watchForFinalSnapshot(url, latest.graph);
        } catch {
          retryDelay = Math.min(20_000, retryDelay * 2);
          schedule();
        }
      }
      schedule();
    }

    async function load() {
      let graph: GraphData | undefined;
      let status: string | null = null;
      if (graphUrl) {
        ({ graph, status } = await readGraph(graphUrl));
      } else if (!demoRequested) {
        const cachedGraph = sessionStorage.getItem('devgraph_pipeline_graph');
        const cachedNodes = sessionStorage.getItem('devgraph_pipeline_nodes');
        if (cachedGraph || cachedNodes) {
          try {
            graph = parseGraphData(cachedGraph ? JSON.parse(cachedGraph) : { nodes: JSON.parse(cachedNodes!) });
          } catch {
            throw new Error('Cached graph data is invalid. Open an index from the console.');
          }
        }
      }
      if (signal.aborted) return;
      if (graph?.nodes.length) activateValidatedGraph(graph);
      else resetGraphData();
      setSnapshot(graph ?? null);
      setLoadedWorkspaceKey(workspaceKey);
      if (graph?.nodes.length) setGraphVersion(v => v + 1);
      if (graph && graphUrl && isIndexingStatus(status)) watchForFinalSnapshot(graphUrl, graph);
    }
    load().catch(error => {
      if (!controller.signal.aborted) setGraphLoadError(error instanceof Error ? error.message : 'Unable to load this graph.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => {
      controller.abort();
      clearTimeout(refreshTimer);
    };
  }, [requestedIndexId, demoRequested, workspaceKey]);
  return { isMounted, indexId: requestedIndexId, snapshot, loading, graphVersion, graphLoadError, hideGraph: loading || Boolean(graphLoadError) || loadedWorkspaceKey !== workspaceKey };
}
