import type { GraphHttpMethod } from "./http-methods";
export interface LineRange {
  start: number;
  end: number;
}

export interface CommitDetail {
  sha: string;
  author: string;
  timestamp: string;
  message: string;
  ai_commit_analysis: string;
}

export interface NodeRelation {
  id: string;
  name: string;
  type: "Service" | "Function" | "APIEndpoint" | "DBTable" | "Class" | "ExternalPackage"
    | "Module" | "Type" | "Component" | "Document" | "Decision" | "Asset"
    | "Author" | "Subsystem" | "Job" | "Infra" | "Package";
  relationship: string;
}

export type NodeType =
  | "Service" | "Function" | "APIEndpoint" | "DBTable" | "Class" | "ExternalPackage"
  | "Module" | "Type" | "Component" | "Document" | "Decision" | "Asset"
  | "Author" | "Subsystem" | "Job" | "Infra" | "Package";

export interface BaseGraphNode {
  id: string;
  name: string;
  type: NodeType;
  file_path: string | null;
  line_range: LineRange | null;
  ai_analysis: string;
  commit_history: CommitDetail[];
  direct_dependents: NodeRelation[];
  direct_dependencies: NodeRelation[];
}

export interface ServiceGraphNode extends BaseGraphNode {
  type: "Service";
  language: string;
  port: number | null;
  git_repo: string;
}

export interface FunctionGraphNode extends BaseGraphNode {
  type: "Function";
  signature: string;
  visibility: "public" | "private";
  complexity: number;
  tested_by: string[];
}

export interface APIEndpointGraphNode extends BaseGraphNode {
  type: "APIEndpoint";
  method: GraphHttpMethod;
  path: string;
}

export interface DBTableColumn {
  name: string;
  data_type: string;
}

export interface DBTableGraphNode extends BaseGraphNode {
  type: "DBTable";
  engine: string;
  columns: DBTableColumn[];
}

export interface ClassGraphNode extends BaseGraphNode {
  type: "Class";
  visibility: "public" | "private";
  extends: string | null;
}

export interface ExternalPackageGraphNode extends BaseGraphNode {
  type: "ExternalPackage";
  package_name: string;
  version: string;
  registry: string;
}

// ─── Structural expansion types (modules, contracts, UI components) ──────────

/** A source file as a first-class graph entity — the import graph's endpoints. */
export interface ModuleGraphNode extends BaseGraphNode {
  type: "Module";
  language: string;
  /** Outbound import statements found in the file (internal + external). */
  importCount: number;
  /** Exported symbols of the module (ESM/CommonJS surface). */
  exportCount: number;
}

/** A type-level contract: interface, type alias, or enum. */
export interface TypeGraphNode extends BaseGraphNode {
  type: "Type";
  kind: "interface" | "type" | "enum";
  exported: boolean;
  extendsName: string | null;
}

/** A UI component — a JSX-returning function/component in a .tsx/.jsx file. */
export interface ComponentGraphNode extends BaseGraphNode {
  type: "Component";
  framework: string;
  exported: boolean;
  signature: string;
  complexity: number;
}

// ─── Knowledge-layer types (docs, decisions, assets, people, clusters) ───────

/** A documentation file (markdown, rst, plain text). */
export interface DocumentGraphNode extends BaseGraphNode {
  type: "Document";
  docKind: string;
  title: string;
}

/** An architectural decision — an ADR/RFC document or an in-code NOTE/WHY anchor. */
export interface DecisionGraphNode extends BaseGraphNode {
  type: "Decision";
  source: "adr" | "comment";
  title: string;
}

/** A non-source asset tracked in the repository (image, pdf, media, archive). */
export interface AssetGraphNode extends BaseGraphNode {
  type: "Asset";
  assetKind: string;
}

/** A human contributor derived from commit history — the ownership graph. */
export interface AuthorGraphNode extends BaseGraphNode {
  type: "Author";
  displayName: string;
  commitCount: number;
}

/** A label-propagation community cluster — a named subsystem of the codebase. */
export interface SubsystemGraphNode extends BaseGraphNode {
  type: "Subsystem";
  label: string;
  memberCount: number;
}

// ─── Entrypoint & platform types ─────────────────────────────────────────────

/** A non-HTTP entrypoint: cron task or queue consumer. */
export interface JobGraphNode extends BaseGraphNode {
  type: "Job";
  jobKind: "cron" | "queue";
  schedule: string | null;
}

/** A deployment/platform resource (Dockerfile, compose service, Terraform resource, k8s object). */
export interface InfraGraphNode extends BaseGraphNode {
  type: "Infra";
  infraKind: "docker" | "compose" | "terraform" | "k8s";
  resources: string[];
}

/** An internal monorepo workspace package (npm workspace, Cargo member, Go module). */
export interface PackageGraphNode extends BaseGraphNode {
  type: "Package";
  manager: "npm" | "cargo" | "go";
  version: string;
}

export type StrictGraphNode =
  | ServiceGraphNode
  | FunctionGraphNode
  | APIEndpointGraphNode
  | DBTableGraphNode
  | ClassGraphNode
  | ExternalPackageGraphNode
  | ModuleGraphNode
  | TypeGraphNode
  | ComponentGraphNode
  | DocumentGraphNode
  | DecisionGraphNode
  | AssetGraphNode
  | AuthorGraphNode
  | SubsystemGraphNode
  | JobGraphNode
  | InfraGraphNode
  | PackageGraphNode;
