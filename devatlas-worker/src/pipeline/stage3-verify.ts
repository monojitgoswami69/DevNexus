/**
 * Stage 3 — internal verification of the classified graph, before any Gemini
 * tokens are spent.
 *
 * This is a distinct, self-contained stage: it sanity-checks Stage 2's own
 * output and quarantines nodes that fail an error-level check so the pipeline
 * never pays to analyse structurally broken data.
 *
 * Checks:
 *   1. No duplicate node IDs.
 *   2. Source locations agree with the repository tree and loaded files.
 *   3. Relationships use live endpoints, supported labels and reciprocal records.
 *   4. An endpoint with a known HTTP method has an outgoing Function handler.
 */

import { isGraphHttpMethod } from "../../../shared/http-methods";
import { isGraphRelationship } from "../../../shared/relationships";
import type { LineRange, NodeRelation, StrictGraphNode } from "../../../shared/graph-types";
import type {
  VerificationIssue, VerificationReport, WorkingNode,
} from "./types";

export interface Stage3Output {
  /** Nodes that passed. Quarantined nodes are removed, with edges to them pruned. */
  nodes: WorkingNode[];
  report: VerificationReport;
}

/**
 * Node types that legitimately have no file: derived entities (authors,
 * communities). They skip the file/line checks entirely.
 */
const NULL_PATH_TYPES = new Set(["ExternalPackage", "Author", "Subsystem"]);

/** Node types whose file exists but whose length is not line-based. */
const LINE_RANGE_OPTIONAL = new Set(["Asset", "Infra"]);

function isValidLineRange(range: LineRange | null): range is LineRange {
  return !!range && Number.isSafeInteger(range.start) && Number.isSafeInteger(range.end)
    && range.start >= 1 && range.end >= range.start;
}

function relationKey({ id, relationship }: NodeRelation): string {
  return JSON.stringify([id, relationship]);
}

function relationTo({ id, name, type }: StrictGraphNode, relationship: string): NodeRelation {
  return { id, name, type, relationship };
}

export function runStage3(
  nodes: WorkingNode[],
  files: Record<string, string>,
  knownPaths?: ReadonlySet<string>,
): Stage3Output {
  const issues: VerificationIssue[] = [];
  const quarantined = new Set<string>();

  // Line counts computed once per file.
  const lineCounts = new Map<string, number>();
  for (const [path, content] of Object.entries(files)) {
    lineCounts.set(path, content.split("\n").length);
  }

  // ── 1. Duplicate node IDs ───────────────────────────────────────────────────
  const seenIds = new Map<string, WorkingNode>();
  const unique: WorkingNode[] = [];

  for (const wn of nodes) {
    const existing = seenIds.get(wn.node.id);
    if (existing) {
      issues.push({
        code: "DUPLICATE_NODE_ID",
        severity: "error",
        nodeId: wn.node.id,
        detail:
          `Duplicate id: '${wn.node.name}' (${wn.node.type}) in ` +
          `${wn.sourceFile ?? "n/a"} collides with '${existing.node.name}' ` +
          `(${existing.node.type}) in ${existing.sourceFile ?? "n/a"}. ` +
          `The later definition was dropped.`,
      });
      continue; // drop the duplicate, keep the first
    }
    seenIds.set(wn.node.id, wn);
    unique.push(wn);
  }

  // Validate source locations before using a node as an edge endpoint.
  for (const { node } of unique) {
    const { file_path: path, line_range: range } = node;
    const totalLines = path ? lineCounts.get(path) : undefined;
    let issue: Pick<VerificationIssue, "code" | "detail"> | undefined;
    if (range !== null && !isValidLineRange(range)) {
      issue = { code: "LINE_RANGE_OUT_OF_BOUNDS", detail: "line_range must contain ordered positive safe integers." };
    } else if (NULL_PATH_TYPES.has(node.type) && path !== null) {
      issue = { code: "FILE_NOT_FOUND", detail: `${node.type} must have a null file_path.` };
    } else if (!path && node.type !== "Service" && !NULL_PATH_TYPES.has(node.type)) {
      issue = { code: "FILE_NOT_FOUND", detail: `${node.type} '${node.name}' has no file_path.` };
    } else if (path && totalLines === undefined && !knownPaths?.has(path)) {
      issue = { code: "FILE_NOT_FOUND", detail: `file_path '${path}' is not among the fetched sources or known paths.` };
    } else if (path && !range && node.type !== "Service" && !LINE_RANGE_OPTIONAL.has(node.type)) {
      issue = { code: "LINE_RANGE_MISSING", detail: `${node.type} '${node.name}' has no line_range.` };
    } else if (range && totalLines !== undefined && range.end > totalLines) {
      issue = { code: "LINE_RANGE_OUT_OF_BOUNDS", detail: `line_range end ${range.end} exceeds ${path} which has ${totalLines} line(s).` };
    }
    if (issue) {
      issues.push({ ...issue, severity: "error", nodeId: node.id });
      quarantined.add(node.id);
      continue;
    }

    if ((node.type === "Function" || node.type === "Class") &&
        totalLines !== undefined && totalLines > 20 && range?.start === 1 && range.end === totalLines) {
      issues.push({
        code: "LINE_RANGE_OUT_OF_BOUNDS", severity: "warning", nodeId: node.id,
        detail: `${node.type} '${node.name}' spans the whole file (1-${totalLines}), which suggests the range was not derived from the AST.`,
      });
    }
  }

  const live = unique.filter(({ node }) => !quarantined.has(node.id));
  const byId = new Map(live.map(({ node }) => [node.id, node]));
  const incoming = new Map<string, Map<string, NodeRelation>>();

  function cleanRelations(node: StrictGraphNode, direction: "direct_dependencies" | "direct_dependents"): NodeRelation[] {
    const seen = new Set<string>();
    const clean: NodeRelation[] = [];
    for (const relation of node[direction]) {
      const target = byId.get(relation.id);
      const key = relationKey(relation);
      const detail = `${direction} references '${relation.id}' via '${relation.relationship}'.`;
      if (relation.id === node.id) {
        issues.push({ code: "SELF_EDGE", severity: "warning", nodeId: node.id, detail });
      } else if (!target) {
        issues.push({ code: "DANGLING_EDGE", severity: "error", nodeId: node.id, detail: `${detail} Referenced node is unavailable.` });
      } else if (!isGraphRelationship(relation.relationship)) {
        issues.push({ code: "INVALID_EDGE_LABEL", severity: "error", nodeId: node.id, detail });
      } else if (seen.has(key)) {
        issues.push({ code: "DUPLICATE_EDGE", severity: "warning", nodeId: node.id, detail });
      } else {
        if (relation.type !== target.type || relation.name !== target.name) {
          issues.push({ code: "STALE_EDGE_METADATA", severity: "warning", nodeId: node.id, detail });
        }
        seen.add(key);
        clean.push(relationTo(target, relation.relationship));
      }
    }
    return clean;
  }

  // Outgoing dependencies are the edge list that both graph publishers use.
  // Reconstruct their incoming mirrors while preserving existing incoming order.
  for (const { node } of live) {
    node.direct_dependencies = cleanRelations(node, "direct_dependencies");
    for (const dependency of node.direct_dependencies) {
      let mirrors = incoming.get(dependency.id);
      if (!mirrors) incoming.set(dependency.id, mirrors = new Map());
      const mirror = relationTo(node, dependency.relationship);
      mirrors.set(relationKey(mirror), mirror);
    }
  }
  for (const { node } of live) {
    const mirrors = incoming.get(node.id);
    node.direct_dependents = cleanRelations(node, "direct_dependents").filter(relation => {
      if (mirrors?.delete(relationKey(relation))) return true;
      issues.push({
        code: "ASYMMETRIC_EDGE", severity: "warning", nodeId: node.id,
        detail: `'${relation.id}' -[${relation.relationship}]-> '${node.id}' has no outgoing dependency. Incoming relation pruned.`,
      });
      return false;
    });
    if (!mirrors) continue;
    for (const relation of mirrors.values()) {
      issues.push({
        code: "ASYMMETRIC_EDGE", severity: "warning", nodeId: relation.id,
        detail: `'${relation.id}' -[${relation.relationship}]-> '${node.id}' had no incoming mirror. Mirror restored.`,
      });
      node.direct_dependents.push(relation);
    }
  }

  // Validate handlers against the cleaned outgoing relationships.
  for (const wn of live) {
    if (wn.node.type !== "APIEndpoint") continue;

    const methodUnspecified = wn.node.method === "UNSPECIFIED";
    const hasHandler = wn.node.direct_dependencies.some(
      (r) => r.relationship === "HANDLES" && (r.type === "Function" || (methodUnspecified && r.type === "Class")),
    );

    if (!hasHandler) {
      const canRetain = methodUnspecified || wn.allowUnresolvedHandler;
      issues.push({
        code: "ORPHANED_ENDPOINT", severity: canRetain ? "warning" : "error", nodeId: wn.node.id,
        detail:
          `APIEndpoint '${wn.node.name}' has no HANDLES edge to a handler. ` +
          `Its handler could not be resolved in ${wn.node.file_path ?? "unknown file"}.`,
      });
      if (!canRetain) quarantined.add(wn.node.id);
    }
  }

  // ── Finalise ────────────────────────────────────────────────────────────────
  const kept = unique.filter((w) => !quarantined.has(w.node.id));

  // Prune once more: quarantining orphaned endpoints can dangle further edges.
  const finalIds = new Set(kept.map((w) => w.node.id));
  for (const wn of kept) {
    wn.node.direct_dependencies = wn.node.direct_dependencies.filter((r) => finalIds.has(r.id));
    wn.node.direct_dependents = wn.node.direct_dependents.filter((r) => finalIds.has(r.id));
  }

  const counts: Record<string, number> = {};
  for (const issue of issues) {
    counts[issue.code] = (counts[issue.code] ?? 0) + 1;
  }

  const errorCount = issues.filter((i) => i.severity === "error").length;

  return {
    nodes: kept,
    report: {
      // "passed" means no error-level issues; warnings do not block the pipeline.
      passed: errorCount === 0,
      checked: nodes.length,
      issues,
      quarantinedIds: [...quarantined],
      counts,
    },
  };
}

/**
 * Independent schema conformance check, used by the harness and by the
 * orchestrator's final assertion. Verifies field presence and types against the
 * node schema rather than trusting TypeScript alone, since nodes cross a JSON
 * boundary before reaching the client.
 */
export function assertSchemaConformance(nodes: StrictGraphNode[]): string[] {
  const violations: string[] = [];
  const TYPES = new Set([
    "Service", "Function", "APIEndpoint", "DBTable", "Class", "ExternalPackage",
    "Module", "Type", "Component", "Document", "Decision", "Asset",
    "Author", "Subsystem", "Job", "Infra", "Package",
  ]);
  const NULL_PATH = new Set(["ExternalPackage", "Author", "Subsystem"]);
  const VISIBILITY = new Set(["public", "private"]);

  for (const n of nodes) {
    const at = `${n.id ?? "<no id>"}`;

    if (typeof n.id !== "string" || !n.id) violations.push(`${at}: id must be a non-empty string`);
    if (typeof n.name !== "string" || !n.name) violations.push(`${at}: name must be a non-empty string`);
    if (!TYPES.has(n.type)) violations.push(`${at}: type '${n.type}' is not in the schema enum`);
    if (typeof n.ai_analysis !== "string") violations.push(`${at}: ai_analysis must be a string`);

    if (NULL_PATH.has(n.type)) {
      if (n.file_path !== null) violations.push(`${at}: ${n.type}.file_path must be null`);
    } else if (n.type !== "Service" && typeof n.file_path !== "string") {
      violations.push(`${at}: file_path must be a string for ${n.type}`);
    }

    if (n.line_range !== null && !isValidLineRange(n.line_range)) {
      violations.push(`${at}: line_range must contain ordered positive safe integers or be null`);
    }

    if (!Array.isArray(n.commit_history)) violations.push(`${at}: commit_history must be an array`);
    else for (const c of n.commit_history) {
      for (const f of ["sha", "author", "timestamp", "message", "ai_commit_analysis"] as const) {
        if (typeof c[f] !== "string") violations.push(`${at}: commit_history entry missing string '${f}'`);
      }
    }

    for (const key of ["direct_dependents", "direct_dependencies"] as const) {
      if (!Array.isArray(n[key])) { violations.push(`${at}: ${key} must be an array`); continue; }
      for (const r of n[key]) {
        if (typeof r.id !== "string") violations.push(`${at}: ${key} entry missing string id`);
        if (typeof r.name !== "string") violations.push(`${at}: ${key} entry missing string name`);
        if (!TYPES.has(r.type)) violations.push(`${at}: ${key} entry has invalid type '${r.type}'`);
        if (!isGraphRelationship(r.relationship)) violations.push(`${at}: ${key} entry has invalid relationship '${r.relationship}'`);
      }
    }

    switch (n.type) {
      case "Service":
        if (typeof n.language !== "string") violations.push(`${at}: Service.language must be a string`);
        if (n.port !== null && typeof n.port !== "number") violations.push(`${at}: Service.port must be number|null`);
        if (typeof n.git_repo !== "string") violations.push(`${at}: Service.git_repo must be a string`);
        break;
      case "Function":
        if (typeof n.signature !== "string") violations.push(`${at}: Function.signature must be a string`);
        if (!VISIBILITY.has(n.visibility)) violations.push(`${at}: Function.visibility must be public|private`);
        if (typeof n.complexity !== "number") violations.push(`${at}: Function.complexity must be a number`);
        if (!Array.isArray(n.tested_by) || n.tested_by.some((t) => typeof t !== "string")) {
          violations.push(`${at}: Function.tested_by must be string[]`);
        }
        break;
      case "APIEndpoint":
        if (!isGraphHttpMethod(n.method)) violations.push(`${at}: APIEndpoint.method '${n.method}' not in enum`);
        if (typeof n.path !== "string") violations.push(`${at}: APIEndpoint.path must be a string`);
        break;
      case "DBTable":
        if (typeof n.engine !== "string") violations.push(`${at}: DBTable.engine must be a string`);
        if (!Array.isArray(n.columns)) violations.push(`${at}: DBTable.columns must be an array`);
        else for (const c of n.columns) {
          if (typeof c.name !== "string" || typeof c.data_type !== "string") {
            violations.push(`${at}: DBTable.columns entry must be {name, data_type} strings`);
          }
        }
        break;
      case "Class":
        if (!VISIBILITY.has(n.visibility)) violations.push(`${at}: Class.visibility must be public|private`);
        if (n.extends !== null && typeof n.extends !== "string") violations.push(`${at}: Class.extends must be string|null`);
        break;
      case "ExternalPackage":
        if (typeof n.package_name !== "string") violations.push(`${at}: ExternalPackage.package_name must be a string`);
        if (typeof n.version !== "string") violations.push(`${at}: ExternalPackage.version must be a string`);
        if (typeof n.registry !== "string") violations.push(`${at}: ExternalPackage.registry must be a string`);
        break;
      case "Module":
        if (typeof n.language !== "string") violations.push(`${at}: Module.language must be a string`);
        if (typeof n.importCount !== "number") violations.push(`${at}: Module.importCount must be a number`);
        if (typeof n.exportCount !== "number") violations.push(`${at}: Module.exportCount must be a number`);
        break;
      case "Type":
        if (!["interface", "type", "enum"].includes(n.kind)) violations.push(`${at}: Type.kind must be interface|type|enum`);
        if (typeof n.exported !== "boolean") violations.push(`${at}: Type.exported must be a boolean`);
        if (n.extendsName !== null && typeof n.extendsName !== "string") violations.push(`${at}: Type.extendsName must be string|null`);
        break;
      case "Component":
        if (typeof n.framework !== "string") violations.push(`${at}: Component.framework must be a string`);
        if (typeof n.exported !== "boolean") violations.push(`${at}: Component.exported must be a boolean`);
        if (typeof n.signature !== "string") violations.push(`${at}: Component.signature must be a string`);
        if (typeof n.complexity !== "number") violations.push(`${at}: Component.complexity must be a number`);
        break;
      case "Document":
        if (typeof n.docKind !== "string") violations.push(`${at}: Document.docKind must be a string`);
        if (typeof n.title !== "string") violations.push(`${at}: Document.title must be a string`);
        break;
      case "Decision":
        if (n.source !== "adr" && n.source !== "comment") violations.push(`${at}: Decision.source must be adr|comment`);
        if (typeof n.title !== "string") violations.push(`${at}: Decision.title must be a string`);
        break;
      case "Asset":
        if (typeof n.assetKind !== "string") violations.push(`${at}: Asset.assetKind must be a string`);
        break;
      case "Author":
        if (typeof n.displayName !== "string") violations.push(`${at}: Author.displayName must be a string`);
        if (typeof n.commitCount !== "number") violations.push(`${at}: Author.commitCount must be a number`);
        break;
      case "Subsystem":
        if (typeof n.label !== "string") violations.push(`${at}: Subsystem.label must be a string`);
        if (typeof n.memberCount !== "number") violations.push(`${at}: Subsystem.memberCount must be a number`);
        break;
      case "Job":
        if (n.jobKind !== "cron" && n.jobKind !== "queue") violations.push(`${at}: Job.jobKind must be cron|queue`);
        if (n.schedule !== null && typeof n.schedule !== "string") violations.push(`${at}: Job.schedule must be string|null`);
        break;
      case "Infra":
        if (!["docker", "compose", "terraform", "k8s"].includes(n.infraKind)) violations.push(`${at}: Infra.infraKind must be docker|compose|terraform|k8s`);
        if (!Array.isArray(n.resources) || n.resources.some((r) => typeof r !== "string")) {
          violations.push(`${at}: Infra.resources must be string[]`);
        }
        break;
      case "Package":
        if (!["npm", "cargo", "go"].includes(n.manager)) violations.push(`${at}: Package.manager must be npm|cargo|go`);
        if (typeof n.version !== "string") violations.push(`${at}: Package.version must be a string`);
        break;
    }

    // Visual properties must never appear — they are derived at render time.
    for (const forbidden of ["shape", "color", "size"]) {
      if (forbidden in (n as unknown as Record<string, unknown>)) {
        violations.push(`${at}: must not carry visual property '${forbidden}'`);
      }
    }
  }

  return violations;
}
