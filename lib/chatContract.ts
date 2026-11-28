import { isRecord, isStringList } from './wire';

export interface ChangelogNodeRef {
  id: string;
  name: string;
  type: string;
  action: 'added' | 'modified';
  previous_name?: string;
}

export interface ChangelogEdgeChange {
  source: string;
  target: string;
  label: string;
  action: 'added' | 'removed';
}

export interface ChangelogSplitSpec {
  source_id: string;
  into: { id: string; name: string; type: string }[];
  keep_source?: boolean;
}

export interface ChangelogMergeSpec {
  source_ids: string[];
  into: { id: string; name: string; type: string };
}

export interface ChangelogDiffData {
  change_summary: string;
  removed_node_ids: string[];
  added_or_modified_nodes: ChangelogNodeRef[];
  impacted_node_ids: string[];
  edge_changes?: ChangelogEdgeChange[];
  split_nodes?: ChangelogSplitSpec[];
  merged_nodes?: ChangelogMergeSpec[];
  introduced_cycles?: string[][];
}

export interface BlastRadiusData {
  target_id: string;
  target_name: string;
  target_type: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  max_hops: number;
  total_impacted: number;
  impacted_node_ids: string[];
  hop_by_node_id: Record<string, number>;
  impacted_endpoints: { id: string; name: string; hop: number }[];
  summary: string;
}

function isNamedNode(v: unknown): v is { id: string; name: string; type: string } {
  return isRecord(v) && typeof v.id === 'string' && typeof v.name === 'string' && typeof v.type === 'string';
}

function isEdgeChange(v: unknown): v is ChangelogEdgeChange {
  return isRecord(v)
    && typeof v.source === 'string'
    && typeof v.target === 'string'
    && typeof v.label === 'string'
    && (v.action === 'added' || v.action === 'removed');
}

function isSplitSpec(v: unknown): v is ChangelogSplitSpec {
  return isRecord(v)
    && typeof v.source_id === 'string'
    && Array.isArray(v.into)
    && v.into.every(isNamedNode)
    && (v.keep_source === undefined || v.keep_source === null || typeof v.keep_source === 'boolean');
}

function isMergeSpec(v: unknown): v is ChangelogMergeSpec {
  return isRecord(v)
    && isStringList(v.source_ids)
    && isNamedNode(v.into);
}

export function isChangelog(v: unknown): v is ChangelogDiffData {
  return isRecord(v)
    && typeof v.change_summary === 'string'
    && isStringList(v.removed_node_ids)
    && isStringList(v.impacted_node_ids)
    && Array.isArray(v.added_or_modified_nodes)
    && v.added_or_modified_nodes.every((item: unknown) =>
      isRecord(item)
      && (item.action === 'added' || item.action === 'modified')
      && (item.previous_name === undefined || item.previous_name === null || typeof item.previous_name === 'string')
      && isNamedNode(item))
    && (v.edge_changes === undefined || (Array.isArray(v.edge_changes) && v.edge_changes.every(isEdgeChange)))
    && (v.split_nodes === undefined || (Array.isArray(v.split_nodes) && v.split_nodes.every(isSplitSpec)))
    && (v.merged_nodes === undefined || (Array.isArray(v.merged_nodes) && v.merged_nodes.every(isMergeSpec)))
    && (v.introduced_cycles === undefined || (Array.isArray(v.introduced_cycles) && v.introduced_cycles.every(isStringList)));
}

export function isBlastRadius(v: unknown): v is BlastRadiusData {
  return isRecord(v) &&
    typeof v.target_id === 'string' &&
    typeof v.target_name === 'string' &&
    typeof v.target_type === 'string' &&
    (v.severity === 'critical' || v.severity === 'high' || v.severity === 'medium' || v.severity === 'low') &&
    typeof v.max_hops === 'number' && Number.isFinite(v.max_hops) &&
    typeof v.total_impacted === 'number' && Number.isFinite(v.total_impacted) &&
    isStringList(v.impacted_node_ids) &&
    isRecord(v.hop_by_node_id) && Object.values(v.hop_by_node_id).every((hop) => typeof hop === 'number' && Number.isFinite(hop)) &&
    Array.isArray(v.impacted_endpoints) && v.impacted_endpoints.every((ep: unknown) =>
      isRecord(ep) && typeof ep.id === 'string' && typeof ep.name === 'string' && typeof ep.hop === 'number') &&
    typeof v.summary === 'string';
}

export interface ChatReply {
  answer: string;
  resolvedNodes: { id: string; name: string; type: string }[];
  toolCalls: { name: string; args: Record<string, unknown>; result: unknown }[];
  highlightedNodeId: string | null;
  predictedChangelog?: ChangelogDiffData | null;
  blastRadius?: BlastRadiusData | null;
}

export function getBlastRadii({ toolCalls, blastRadius }: Pick<ChatReply, 'toolCalls' | 'blastRadius'>): BlastRadiusData[] {
  const byTargetId = new Map<string, BlastRadiusData>();
  for (const { name, result } of toolCalls) {
    if (name === 'analyzeBlastRadius' && isRecord(result) && isBlastRadius(result.blastRadius)) {
      byTargetId.set(result.blastRadius.target_id, result.blastRadius);
    }
  }
  return byTargetId.size ? [...byTargetId.values()] : blastRadius ? [blastRadius] : [];
}

export function isChatReply(v: unknown): v is ChatReply {
  return isRecord(v) && typeof v.answer === 'string' && (v.highlightedNodeId === null || typeof v.highlightedNodeId === 'string') &&
    Array.isArray(v.resolvedNodes) && v.resolvedNodes.every(isNamedNode) && Array.isArray(v.toolCalls) &&
    v.toolCalls.every((t: unknown) => isRecord(t) && typeof t.name === 'string' && isRecord(t.args) && 'result' in t) &&
    (v.predictedChangelog == null || isChangelog(v.predictedChangelog)) &&
    (v.blastRadius == null || isBlastRadius(v.blastRadius));
}
