import { isRecord, isStringList } from './wire';

export interface ChangelogDiffData {
  change_summary: string;
  removed_node_ids: string[];
  added_or_modified_nodes: { id: string; name: string; type: string; action: 'added' | 'modified' }[];
  impacted_node_ids: string[];
}

function isNamedNode(v: unknown): v is { id: string; name: string; type: string } {
  return isRecord(v) && typeof v.id === 'string' && typeof v.name === 'string' && typeof v.type === 'string';
}

export function isChangelog(v: unknown): v is ChangelogDiffData {
  return isRecord(v) && typeof v.change_summary === 'string' && isStringList(v.removed_node_ids) &&
    isStringList(v.impacted_node_ids) && Array.isArray(v.added_or_modified_nodes) && v.added_or_modified_nodes.every((item: unknown) =>
      isRecord(item) && (item.action === 'added' || item.action === 'modified') && isNamedNode(item));
}

export interface ChatReply {
  answer: string;
  resolvedNodes: { id: string; name: string; type: string }[];
  toolCalls: { name: string; args: Record<string, unknown>; result: unknown }[];
  highlightedNodeId: string | null;
  predictedChangelog?: ChangelogDiffData | null;
}

export function isChatReply(v: unknown): v is ChatReply {
  return isRecord(v) && typeof v.answer === 'string' && (v.highlightedNodeId === null || typeof v.highlightedNodeId === 'string') &&
    Array.isArray(v.resolvedNodes) && v.resolvedNodes.every(isNamedNode) && Array.isArray(v.toolCalls) &&
    v.toolCalls.every((t: unknown) => isRecord(t) && typeof t.name === 'string' && isRecord(t.args) && 'result' in t) &&
    (v.predictedChangelog == null || isChangelog(v.predictedChangelog));
}
