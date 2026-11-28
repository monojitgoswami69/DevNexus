import type { GraphNode } from "./graph-types";

export const EMBEDDING_MODEL = "Xenova/bge-small-en-v1.5";
export const EMBEDDING_DIMS = 384;
export const EMBEDDING_QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

const STOP_WORDS = new Set([
  "the", "is", "in", "at", "of", "a", "an", "and", "or", "to", "for",
  "this", "that", "how", "does", "what", "which", "where", "why", "who",
  "are", "was", "were", "be", "been", "being", "have", "has", "had",
  "do", "did", "will", "would", "could", "should", "may", "might",
  "about", "with", "from", "into", "through", "during", "before",
  "after", "above", "below", "between", "out", "off", "over", "under",
  "again", "further", "then", "once", "here", "there", "when", "all",
  "each", "every", "both", "few", "more", "most", "other", "some",
  "such", "only", "own", "same", "than", "too", "very", "can", "just",
  "work", "end", "use", "tell", "me", "codebase", "project", "handle", "handles",
  "depends", "depend", "dependents", "dependencies", "callers", "callees",
  "function", "functions", "service", "services", "table", "tables",
  "endpoint", "endpoints", "class", "classes", "package", "packages",
  "module", "modules", "component", "components", "document", "documents",
  "decision", "decisions", "asset", "assets", "author", "authors",
  "subsystem", "subsystems", "job", "jobs", "infra",
]);

/** Builds a compact natural-language + structural representation for 384-dim embedding. */
export function buildNodeEmbeddingText(node: GraphNode): string {
  const parts: string[] = [`[${node.type}] ${node.name}`];
  if (node.file_path) parts.push(`file: ${node.file_path}`);
  switch (node.type) {
    case "Function":
      if (node.signature) parts.push(`signature: ${node.signature}`);
      break;
    case "APIEndpoint":
      parts.push(`route: ${node.method} ${node.path}`);
      break;
    case "DBTable":
      if (node.columns.length) {
        parts.push(`columns: ${node.columns.slice(0, 12).map((c) => `${c.name}:${c.data_type}`).join(", ")}`);
      }
      break;
    case "Service":
      if (node.language) parts.push(`language: ${node.language}`);
      break;
    case "Class":
      if (node.extends) parts.push(`extends: ${node.extends}`);
      break;
    case "Component":
      if (node.framework) parts.push(`framework: ${node.framework}`);
      break;
    case "Document":
    case "Decision":
      if (node.title) parts.push(`title: ${node.title}`);
      break;
    default:
      break;
  }
  if (node.direct_dependencies.length) {
    parts.push(`uses: ${node.direct_dependencies.slice(0, 8).map((d) => `${d.relationship} ${d.name}`).join(", ")}`);
  }
  if (node.direct_dependents.length) {
    parts.push(`used by: ${node.direct_dependents.slice(0, 8).map((d) => `${d.relationship} ${d.name}`).join(", ")}`);
  }
  if (node.ai_analysis) parts.push(node.ai_analysis.slice(0, 800));
  return parts.join("\n").slice(0, 1600);
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export function tokenizeSearchQuery(query: string): string[] {
  const raw = query.toLowerCase()
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
  return [...new Set(raw)];
}

function tokenizeDocument(text: string): string[] {
  return text.toLowerCase()
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1);
}

export interface ScoredNode {
  node: GraphNode;
  score: number;
}

/** BM25 ranking across node name, path, signature/route, and AI analysis. */
export function bm25ScoreNodes(
  query: string,
  nodes: readonly GraphNode[],
): ScoredNode[] {
  const terms = tokenizeSearchQuery(query);
  if (!terms.length || !nodes.length) return [];

  const qLower = query.toLowerCase().trim();
  const docs = nodes.map((node) => {
    const extra = node.type === "Function" ? node.signature
      : node.type === "APIEndpoint" ? `${node.method} ${node.path}`
      : node.type === "DBTable" ? node.columns.map((c) => c.name).join(" ")
      : node.type === "Document" || node.type === "Decision" ? node.title
      : "";
    const nameTokens = tokenizeDocument(node.name);
    const bodyTokens = tokenizeDocument(`${node.file_path ?? ""} ${extra} ${node.ai_analysis}`);
    const freq = new Map<string, number>();
    for (const token of nameTokens) freq.set(token, (freq.get(token) ?? 0) + 2.5);
    for (const token of bodyTokens) freq.set(token, (freq.get(token) ?? 0) + 1);
    const length = nameTokens.length * 2.5 + bodyTokens.length;
    return { node, freq, length };
  });

  const avgLen = docs.reduce((sum, doc) => sum + doc.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const term of terms) {
    let count = 0;
    for (const doc of docs) {
      if (doc.freq.has(term) || [...doc.freq.keys()].some((k) => k.includes(term))) count++;
    }
    df.set(term, count);
  }

  const k1 = 1.2;
  const b = 0.75;
  const results: ScoredNode[] = [];
  for (const doc of docs) {
    let score = 0;
    for (const term of terms) {
      const exactTf = doc.freq.get(term) ?? 0;
      let tf = exactTf;
      if (!tf && term.length >= 4) {
        for (const [token, count] of doc.freq) {
          if (token.includes(term) || (token.length >= 4 && term.includes(token))) {
            tf += count * 0.5;
          }
        }
      }
      if (!tf) continue;
      const n = df.get(term) ?? 0;
      const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (doc.length / avgLen))));
    }
    if (score > 0) {
      const nameLower = doc.node.name.toLowerCase();
      if (nameLower === qLower) score += 10;
      else if (qLower.includes(nameLower) && nameLower.length >= 4) score += 3;
      results.push({ node: doc.node, score });
    }
  }
  return results.sort((a, b) => b.score - a.score);
}
