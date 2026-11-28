import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { resetGraphData, type GraphData } from '@/lib/graphStore';
import { activateValidatedGraph } from '@/lib/graph/state';
import { parseGraphData } from '@/lib/graphValidation';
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
    setIsMounted(true);
    setLoading(true);
    setGraphLoadError(null);
    setSnapshot(null);
    resetGraphData();
    setGraphVersion(v => v + 1);
    async function load() {
      let graph: GraphData | undefined;
      if (requestedIndexId) {
        const response = await fetch(`/api/indexes/${encodeURIComponent(requestedIndexId)}/graph`, { signal: controller.signal });
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) throw new Error(errorText(payload, 'Unable to open this index.'));
        graph = parseGraphData(payload);
        if (!graph.nodes.length) throw new Error('This index has no graph data yet.');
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
      if (controller.signal.aborted) return;
      if (graph?.nodes.length) activateValidatedGraph(graph);
      else resetGraphData();
      setSnapshot(graph ?? null);
      setLoadedWorkspaceKey(workspaceKey);
      if (graph?.nodes.length) setGraphVersion(v => v + 1);
    }
    load().catch(error => {
      if (!controller.signal.aborted) setGraphLoadError(error instanceof Error ? error.message : 'Unable to load this graph.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [requestedIndexId, demoRequested, workspaceKey]);
  return { isMounted, indexId: requestedIndexId, snapshot, loading, graphVersion, graphLoadError, hideGraph: loading || Boolean(graphLoadError) || loadedWorkspaceKey !== workspaceKey };
}
