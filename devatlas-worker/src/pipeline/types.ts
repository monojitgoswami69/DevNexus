/**
 * Pipeline-internal types.
 *
 * The public node schema (StrictGraphNode et al.) lives in `@/lib/types` and is
 * the fixed target shape — nothing here may alter its field names or structure.
 * These types describe the intermediate state the pipeline passes between
 * stages before emitting schema-conformant nodes.
 */

import type { StrictGraphNode } from "../../../shared/graph-types";

// ─── Supported surface ────────────────────────────────────────────────────────

/** The only frameworks this pipeline claims to understand. */
export type SupportedFramework = "express" | "nodejs" | "fastapi" | "nextjs" | "flask" | "django";

/** `unknown` means: parsed, but not attributable to a supported framework. */
export type FrameworkTag = SupportedFramework | "unknown";

export type SourceLanguage = "javascript" | "typescript" | "tsx" | "python";

// ─── Stage 1 output: raw AST candidates ───────────────────────────────────────

export interface SourceFile {
  path: string;
  content: string;
  language: SourceLanguage;
  lineCount: number;
}

/** Every candidate carries a real, AST-derived line range. */
export interface LineSpan {
  start: number; // 1-based, inclusive
  end: number;   // 1-based, inclusive
}

export interface RawFunction {
  name: string;
  /** Source-accurate signature text, e.g. "async def read_item(id: int)". */
  signature: string;
  span: LineSpan;
  filePath: string;
  /** Non-null when this function is a method on a class. */
  className: string | null;
  isExported: boolean;
  isAsync: boolean;
  /** Leading docstring / JSDoc, when present. */
  docstring: string | null;
  cyclomatic: number;
  /** Callable references in the body — resolved to node IDs in Stage 2. */
  callees: string[];
  pythonScope?: {
    kind: "module" | "method" | "nested";
    receiver: string | null;
  };
  /** Stable per-declaration key for resolving imports local to this function. */
  pythonScopeId?: string;
  /** JavaScript/TypeScript lexical ancestry; paths are stable within this parse. */
  jsScope?: {
    parentPath: string[];
    path: string[];
    isMethod: boolean;
  };
  js?: {
    /** AST start offset, unique among callables within a file. */
    declaration: number;
    calls: JsCall[];
    exportedNames: string[];
  };
  /** Decorators applied to this function (Python). */
  decorators: string[];
  /** Parameter names, used for FastAPI Depends() extraction. */
  params: RawParam[];
}

export type JsCall =
  | { kind: "local"; declaration: number }
  | { kind: "import"; source: string; member: string };

export interface RawParam {
  name: string;
  typeAnnotation: string | null;
  /** e.g. "Depends(get_db)" — the raw default expression. */
  defaultExpr: string | null;
}

export interface RawClass {
  name: string;
  pythonModuleLevel?: boolean;
  djangoMeta?: { abstract: boolean; proxy: boolean; dbTable?: string };
  span: LineSpan;
  filePath: string;
  extends: string | null;
  /** All base classes, not just the first — needed for BaseModel detection. */
  bases: string[];
  /** True when the base-class argument list contains `table=True` (SQLModel tables). */
  tableKeyword: boolean;
  isExported: boolean;
  decorators: string[];
  methodNames: string[];
  /** Class-body field declarations — Pydantic/ORM column sources. */
  fields: RawField[];
  docstring: string | null;
}

export interface RawField {
  name: string;
  typeAnnotation: string | null;
  defaultExpr: string | null;
  line: number;
}

export interface RawImport {
  /** Module specifier as written, e.g. "express" or "./db". */
  source: string;
  names: string[];
  /** JavaScript/TypeScript named imports: local binding → exported symbol. */
  jsBindings?: { local: string; imported: string }[];
  pythonBindings?: { local: string; member: string | null; scopeId?: string }[];
  isExternal: boolean;
  isRequire: boolean;
  span: LineSpan;
  filePath: string;
}

/** A framework route registration found in the AST, not guessed from a path. */
export interface RawRouteRegistration {
  /** Receiver identifier: "app", "router", or the FastAPI instance name. */
  receiver: string;
  method: string;      // normalised upper-case verb
  routePath: string;   // string-literal argument, quotes stripped
  /** Identifiers passed as handlers, in order. Last is the terminal handler. */
  handlerNames: string[];
  /** Inline (anonymous) handler present rather than a named reference. */
  hasInlineHandler: boolean;
  /** For FastAPI: the decorated function is the handler. */
  decoratedFunctionName: string | null;
  /** Source specifier of a Next.js handler re-exported from another file. */
  handlerSource?: string;
  django?: { offset: number; view: DjangoViewReference | null };
  span: LineSpan;
  filePath: string;
}

export interface DjangoViewReference {
  name: string;
  kind: "reference" | "class-view" | "instance" | "decorator" | "mount";
  /** Points to an exact function declaration in the same file, including nested views. */
  declaration?: string;
  /** The function scope for a direct body import. */
  scopeId?: string;
  /** Exact receiver class when the expression is based on a method parameter. */
  receiverClass?: string;
  /** The first argument, resolved only when the callee is a recognized decorator. */
  wrapped?: DjangoViewReference;
}

/** `module.exports` / `export` surface — the plain-Node.js module boundary. */
export interface RawExport {
  name: string;
  line: number;
  filePath: string;
  kind: "named" | "default" | "commonjs";
}

/** A type-level declaration: interface, type alias, or enum. */
export interface RawType {
  name: string;
  kind: "interface" | "type" | "enum";
  span: LineSpan;
  filePath: string;
  exported: boolean;
  extendsName: string | null;
}

/** A UI component: a JSX-returning function in a .tsx/.jsx file. */
export interface RawComponent {
  name: string;
  span: LineSpan;
  filePath: string;
  exported: boolean;
  /** PascalCase JSX element names referenced in the component body. */
  referencedComponents: string[];
  signature: string;
  complexity: number;
}

/** A non-HTTP entrypoint: cron task or queue consumer registration. */
export interface RawJob {
  name: string;
  kind: "cron" | "queue";
  schedule: string | null;
  span: LineSpan;
  filePath: string;
  /** The task/consumer function the job runs, when statically known. */
  handlerName: string | null;
}

/** SQL table access discovered in string literals or ORM calls. */
export interface RawTableAccess {
  tableName: string;
  accessType: "READ" | "WRITE" | "READ_WRITE";
  /** Enclosing function name, when the access is inside one. */
  enclosingFunction: string | null;
  line: number;
  filePath: string;
}

/** A table/model definition — CREATE TABLE, Pydantic model, or ORM model. */
export interface RawTableDefinition {
  tableName: string;
  engineHint: string | null;
  columns: { name: string; data_type: string }[];
  span: LineSpan;
  filePath: string;
  origin: "sql" | "pydantic" | "orm";
}

export interface DecisionComment {
  line: number;
  kind: string;
  text: string;
}

export interface FileParseResult {
  /** Single-assignment Python aliases that may be used by another file's URL configuration. */
  djangoViewAliases?: Map<string, DjangoViewReference | null>;
  decisionComments?: DecisionComment[];
  file: SourceFile;
  functions: RawFunction[];
  classes: RawClass[];
  imports: RawImport[];
  routes: RawRouteRegistration[];
  exports: RawExport[];
  types: RawType[];
  components: RawComponent[];
  jobs: RawJob[];
  tableAccesses: RawTableAccess[];
  tableDefinitions: RawTableDefinition[];
  /** Set by Stage 2 attribution. */
  framework: FrameworkTag;
  /** Non-fatal parse problems (syntax errors, unsupported constructs). */
  parseErrors: string[];
}

// ─── Stage 2 output ───────────────────────────────────────────────────────────

/** Evidence backing a per-file framework attribution — kept for reporting. */
export interface FrameworkEvidence {
  framework: FrameworkTag;
  confidence: number;
  signals: string[];
}

/**
 * A node plus pipeline-only bookkeeping. The `node` field is the schema-exact
 * payload; everything else is stripped before the node is returned to callers.
 */
export interface WorkingNode {
  node: StrictGraphNode;
  /** Explicit framework registrations can remain visible with unresolved handlers. */
  allowUnresolvedHandler?: boolean;
  /** Which file/framework produced this node. */
  sourceFile: string | null;
  framework: FrameworkTag;
  /** Raw source text for the node's span — fed to Gemini, never stored. */
  sourceExcerpt: string;
}

// ─── Stage 3 output ───────────────────────────────────────────────────────────

export type VerificationSeverity = "error" | "warning";

export interface VerificationIssue {
  code:
    | "DUPLICATE_NODE_ID"
    | "DANGLING_EDGE"
    | "ORPHANED_ENDPOINT"
    | "LINE_RANGE_OUT_OF_BOUNDS"
    | "LINE_RANGE_MISSING"
    | "FILE_NOT_FOUND"
    | "SELF_EDGE"
    | "ASYMMETRIC_EDGE"
    | "DUPLICATE_EDGE"
    | "INVALID_EDGE_LABEL"
    | "STALE_EDGE_METADATA";
  severity: VerificationSeverity;
  nodeId: string;
  detail: string;
}

export interface VerificationReport {
  passed: boolean;
  checked: number;
  issues: VerificationIssue[];
  /** Node IDs removed from the graph because they failed an error-level check. */
  quarantinedIds: string[];
  counts: Record<string, number>;
}

// ─── Stage 5 output ───────────────────────────────────────────────────────────
// Analysis runs in stage5-analyze.ts and mutates node.ai_analysis directly;
// progress is reported through the job, not a separate report object.

// ─── Source chunks for AI analysis ────────────────────────────────────────────

export interface CodeChunk {
  index: number;
  total: number;
  startLine: number;
  endLine: number;
  text: string;
  estimatedTokens: number;
}

// ─── Orchestration ────────────────────────────────────────────────────────────

export type JobStatus =
  | "queued"
  | "running"
  | "graph_built"      // Phase 1 complete — static graph is ready
  | "enriching_commits" // Phase 2 — fetching commit history
  | "analyzing"        // Phase 3 — AI analysis running
  | "completed"
  | "cancelled"
  | "failed";

export type StageName =
  | "fetch"             // shallow clone + smart exclusion
  | "stage1_ast"        // tree-sitter parse
  | "stage2_classify"   // node + edge construction
  | "stage3_verify"     // internal verification
  | "persist"           // return graph, status → graph_built
  | "commit_history"    // Phase 2: fetch all commits, update node histories
  | "ai_analysis";      // Phase 3: per-node rolling window analysis

export interface StageProgress {
  stage: StageName;
  status: "pending" | "running" | "done" | "failed" | "skipped";
  startedAt: string | null;
  finishedAt: string | null;
  detail: string;
  /** 0..1 within this stage. */
  progress: number;
}

export interface TruncationNotice {
  what: string;
  limit: number;
  actual: number;
  detail: string;
}

export interface PipelineJob {
  id: string;
  status: JobStatus;
  repoUrl: string;
  /** Set for native local-directory analysis (no clone). */
  localPath?: string;
  /** Frontend index ID used only for the authenticated completion callback. */
  indexId?: string;
  runId?: string;
  createdAt: string;
  updatedAt: string;
  stages: StageProgress[];
  error: string | null;
  result: PipelineResult | null;
  cancelRequested?: boolean;
  /** Total commits found during Phase 2 (for progress reporting). */
  totalCommits?: number;
  /** Commits processed so far during Phase 2. */
  commitsProcessed?: number;
  /** Nodes analyzed so far during Phase 3. */
  nodesAnalyzed?: number;
}

export interface PipelineResult {
  status: string;
  repo_url: string;
  detected_framework: { framework: string; confidence: number };
  /** Per-file attribution — the monorepo/mixed-stack answer. */
  framework_by_file: Record<string, FrameworkEvidence>;
  total_files_inspected: number;
  nodes: StrictGraphNode[];
  /** Explicit edge transport for clients; derived from node dependencies. */
  edges: GraphEdge[];
  summary: {
    total_components: number;
    functions: number;
    endpoints: number;
    classes: number;
    dependencies: number;
    services: number;
    db_tables: number;
    modules: number;
  };
  reports: {
    verification: VerificationReport;
  };
  /** Every cap the pipeline applied, surfaced rather than silently swallowed. */
  truncations: TruncationNotice[];
  /** True when the AI analysis phase hasn't run (no Gemini key). */
  degraded: boolean;
  degraded_reasons: string[];
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  /**
   * Provenance of the relationship: `extracted` = explicit in the source
   * (an import statement, a route registration, a decorator); `resolved` =
   * derived by the pipeline's name/import resolution (call-site matching).
   */
  provenance?: "extracted" | "resolved";
}
