import { MAX_GRAPH_EDGES, MAX_GRAPH_NODES } from "./graph-limits";
import {
  GRAPH_NODE_TYPES,
  type AnalysisEvidence,
  type CompatibilityCoverage,
  type EnrichmentCoverage,
  type GraphData,
  type GraphEdge,
  type GraphEmbeddings,
  type GraphNode,
  type NodeAnalysis,
} from "./graph-types";
import { isGraphHttpMethod } from "./http-methods";
import { isGraphRelationship } from "./relationships";
import { isRecord } from "./wire";

function member<T extends string>(list: readonly T[], value: unknown): value is T {
  return list.some((item) => item === value);
}

export class GraphValidationError extends Error {
  readonly code = "INVALID_GRAPH";
}

function object(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new GraphValidationError("Expected an object");
  return value;
}

function text(value: unknown, max = 20_000): string {
  if (typeof value !== "string" || value.length > max) throw new GraphValidationError("Invalid graph text");
  return value;
}

function identifier(value: unknown): string {
  const id = text(value, 500);
  if (!id || ["__proto__", "prototype", "constructor"].includes(id)) throw new GraphValidationError("Invalid node identifier");
  return id;
}

function array(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw new GraphValidationError("Invalid graph array size");
  return value;
}

function visibility(value: unknown): "public" | "private" {
  if (value !== "public" && value !== "private") throw new GraphValidationError("Invalid visibility");
  return value;
}

function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new GraphValidationError("Expected a boolean");
  return value;
}

function nonNegativeInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new GraphValidationError("Expected a non-negative integer");
  }
  return value;
}

function fraction(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new GraphValidationError("Invalid coverage fraction");
  }
  return value;
}

export function parseEnrichmentCoverage(value: unknown): EnrichmentCoverage {
  const coverage = object(value);
  const total = nonNegativeInt(coverage.total);
  const analyzed = nonNegativeInt(coverage.analyzed);
  const failed = nonNegativeInt(coverage.failed);
  if (analyzed + failed > total) throw new GraphValidationError("Invalid enrichment totals");
  return { total, analyzed, failed, ...(coverage.reason === undefined ? {} : { reason: text(coverage.reason, 2000) }) };
}

export function parseCompatibilityCoverage(value: unknown): CompatibilityCoverage {
  const coverage = object(value);
  const supported_files = nonNegativeInt(coverage.supported_files);
  const source_files = nonNegativeInt(coverage.source_files);
  if (supported_files > source_files) throw new GraphValidationError("Invalid source file totals");
  return { supported_files, source_files, fraction: fraction(coverage.fraction), threshold: fraction(coverage.threshold) };
}

function parseAnalysisEvidence(value: unknown): AnalysisEvidence | null {
  if (value === null) return null;
  const evidence = object(value);
  const line = nonNegativeInt(evidence.line);
  if (line < 1) throw new GraphValidationError("Invalid analysis evidence line");
  return { path: text(evidence.path, 4096), line, quote: text(evidence.quote, 2000) };
}

export function parseNodeAnalysis(value: unknown): NodeAnalysis {
  const analysis = object(value);
  return {
    summary: text(analysis.summary, 4000),
    findings: array(analysis.findings, 200).map((item) => {
      const finding = object(item);
      return { finding: text(finding.finding, 4000), evidence: parseAnalysisEvidence(finding.evidence) };
    }),
    dependencies: array(analysis.dependencies, 200).map((item) => {
      const dep = object(item);
      return {
        id: identifier(dep.id),
        relationship: text(dep.relationship, 40),
        usage: text(dep.usage, 4000),
        evidence: parseAnalysisEvidence(dep.evidence),
      };
    }),
  };
}

function parseGraphEmbeddings(value: unknown, ids: ReadonlySet<string>): GraphEmbeddings {
  const raw = object(value);
  const model = text(raw.model, 200);
  if (!model) throw new GraphValidationError("Invalid embeddings model");
  const dims = nonNegativeInt(raw.dims);
  if (dims < 1 || dims > 2048) throw new GraphValidationError("Invalid embeddings dimension");
  const rawVectors = object(raw.vectors);
  const vectors: Record<string, number[]> = Object.create(null) as Record<string, number[]>;
  let count = 0;
  for (const [key, entry] of Object.entries(rawVectors)) {
    const id = identifier(key);
    if (!ids.has(id)) throw new GraphValidationError("Embedding references unknown node");
    if (++count > MAX_GRAPH_NODES) throw new GraphValidationError("Too many embeddings");
    const vec = array(entry, dims);
    if (vec.length !== dims || !vec.every((n) => typeof n === "number" && Number.isFinite(n))) {
      throw new GraphValidationError("Invalid embedding vector");
    }
    vectors[id] = vec as number[];
  }
  return { model, dims, vectors };
}

/** Validates the JSON boundary and rebuilds both directions from one edge set. */
export function parseGraphData(input: unknown): GraphData {
  const raw = object(input);
  const ids = new Set<string>();
  const inputNodes = array(raw.nodes, MAX_GRAPH_NODES);
  const nodes = inputNodes.map((item): GraphNode => {
    const n = object(item);
    const id = identifier(n.id);
    if (ids.has(id)) throw new GraphValidationError("Duplicate node identifier");
    ids.add(id);
    const type = text(n.type);
    if (!member(GRAPH_NODE_TYPES, type)) throw new GraphValidationError("Unknown node type");
    let line_range = null;
    if (n.line_range !== null) {
      const span = object(n.line_range);
      const start = Number(span.start), end = Number(span.end);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start) {
        throw new GraphValidationError("Invalid line range");
      }
      line_range = { start, end };
    }
    const analysis = isRecord(n.metadata) ? n.metadata.ai_analysis : undefined;
    const base = {
      id, name: text(n.name, 1000), file_path: n.file_path === null ? null : text(n.file_path, 4096), line_range,
      ai_analysis: text(n.ai_analysis),
      ...(analysis === undefined ? {} : { metadata: { ai_analysis: parseNodeAnalysis(analysis) } }),
      commit_history: array(n.commit_history, 2000).map((entry) => {
        const c = object(entry);
        return { sha: text(c.sha), author: text(c.author), timestamp: text(c.timestamp), message: text(c.message), ai_commit_analysis: text(c.ai_commit_analysis) };
      }),
      direct_dependencies: [], direct_dependents: [],
    };
    switch (type) {
      case "Service": {
        if (n.port !== null && (typeof n.port !== "number" || !Number.isInteger(n.port) || n.port < 1 || n.port > 65535)) {
          throw new GraphValidationError("Invalid port");
        }
        return { ...base, type, language: text(n.language), port: n.port, git_repo: text(n.git_repo) };
      }
      case "Function":
        if (typeof n.complexity !== "number" || !Number.isFinite(n.complexity) || n.complexity < 0) {
          throw new GraphValidationError("Invalid complexity");
        }
        return { ...base, type, signature: text(n.signature), visibility: visibility(n.visibility), complexity: n.complexity, tested_by: array(n.tested_by, 1000).map((x) => text(x)) };
      case "APIEndpoint": {
        const method = text(n.method);
        if (!isGraphHttpMethod(method)) throw new GraphValidationError("Invalid method");
        return { ...base, type, method, path: text(n.path) };
      }
      case "Class":
        return { ...base, type, visibility: visibility(n.visibility), extends: n.extends === null ? null : text(n.extends) };
      case "DBTable":
        return {
          ...base,
          type,
          engine: text(n.engine),
          columns: array(n.columns, 2000).map((column) => {
            const c = object(column);
            return { name: text(c.name), data_type: text(c.data_type) };
          }),
        };
      case "ExternalPackage":
        return { ...base, type, package_name: text(n.package_name), version: text(n.version), registry: text(n.registry) };
      case "Module":
        return { ...base, type, language: text(n.language, 40), importCount: nonNegativeInt(n.importCount), exportCount: nonNegativeInt(n.exportCount) };
      case "Type": {
        const kind = text(n.kind, 20);
        if (!member(["interface", "type", "enum"], kind)) throw new GraphValidationError("Invalid Type.kind");
        return { ...base, type, kind, exported: boolean(n.exported), extendsName: n.extendsName === null ? null : text(n.extendsName, 500) };
      }
      case "Component": {
        const exported = boolean(n.exported);
        if (typeof n.complexity !== "number" || !Number.isFinite(n.complexity) || n.complexity < 0) {
          throw new GraphValidationError("Invalid complexity");
        }
        return { ...base, type, framework: text(n.framework, 40), exported, signature: text(n.signature), complexity: n.complexity };
      }
      case "Document":
        return { ...base, type, docKind: text(n.docKind, 20), title: text(n.title, 500) };
      case "Decision": {
        const source = text(n.source, 20);
        if (!member(["adr", "comment"], source)) throw new GraphValidationError("Invalid Decision.source");
        return { ...base, type, source, title: text(n.title, 500) };
      }
      case "Asset":
        return { ...base, type, assetKind: text(n.assetKind, 20) };
      case "Author":
        return { ...base, type, displayName: text(n.displayName, 200), commitCount: nonNegativeInt(n.commitCount) };
      case "Subsystem":
        return { ...base, type, label: text(n.label, 200), memberCount: nonNegativeInt(n.memberCount) };
      case "Job": {
        const jobKind = text(n.jobKind, 10);
        if (!member(["cron", "queue"], jobKind)) throw new GraphValidationError("Invalid Job.jobKind");
        return { ...base, type, jobKind, schedule: n.schedule === null ? null : text(n.schedule, 100) };
      }
      case "Infra": {
        const infraKind = text(n.infraKind, 20);
        if (!member(["docker", "compose", "terraform", "k8s"], infraKind)) throw new GraphValidationError("Invalid Infra.infraKind");
        return { ...base, type, infraKind, resources: array(n.resources, 50).map((r) => text(r, 200)) };
      }
      case "Package": {
        const manager = text(n.manager, 10);
        if (!member(["npm", "cargo", "go"], manager)) throw new GraphValidationError("Invalid Package.manager");
        return { ...base, type, manager, version: text(n.version, 100) };
      }
    }
  });
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  const edgeIds = new Set<string>();
  function add(source: string, target: string, label: string, id?: string, provenance?: unknown): void {
    if (!ids.has(source) || !ids.has(target) || !isGraphRelationship(label)) throw new GraphValidationError("Invalid graph relationship");
    const key = JSON.stringify([source, target, label]);
    if (seen.has(key)) return;
    seen.add(key);
    const edgeId = id ?? `edge-${edges.length + 1}`;
    if (edgeIds.has(edgeId)) throw new GraphValidationError("Duplicate edge identifier");
    edgeIds.add(edgeId);
    edges.push({
      id: edgeId, source, target, label,
      ...(member(["extracted", "resolved"], provenance) ? { provenance } : {}),
    });
    if (edges.length > MAX_GRAPH_EDGES) throw new GraphValidationError("Too many edges");
  }
  if (raw.edges !== undefined) {
    for (const item of array(raw.edges, MAX_GRAPH_EDGES)) {
      const e = object(item);
      add(identifier(e.source), identifier(e.target), text(e.label), identifier(e.id), e.provenance);
    }
  } else {
    for (const item of inputNodes) {
      const n = object(item);
      for (const rel of array(n.direct_dependencies, MAX_GRAPH_EDGES)) {
        const relation = object(rel);
        add(identifier(n.id), identifier(relation.id), text(relation.relationship));
      }
    }
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const edge of edges) {
    const source = byId.get(edge.source)!, target = byId.get(edge.target)!;
    source.direct_dependencies.push({ id: target.id, name: target.name, type: target.type, relationship: edge.label });
    target.direct_dependents.push({ id: source.id, name: source.name, type: source.type, relationship: edge.label });
  }
  return {
    nodes,
    edges,
    ...(raw.truncations === undefined ? {} : {
      truncations: array(raw.truncations, 500).map((item) => ({
        detail: text(object(item).detail, 1000),
      })),
    }),
    ...(raw.enrichment === undefined ? {} : { enrichment: parseEnrichmentCoverage(raw.enrichment) }),
    ...(raw.compatibility === undefined ? {} : { compatibility: parseCompatibilityCoverage(raw.compatibility) }),
    ...(raw.embeddings === undefined ? {} : { embeddings: parseGraphEmbeddings(raw.embeddings, ids) }),
  };
}
