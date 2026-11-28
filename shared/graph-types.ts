import type { GraphHttpMethod } from "./http-methods";
import type { GraphRelationship } from "./relationships";

export const GRAPH_NODE_TYPES = [
  "Service", "Function", "APIEndpoint", "DBTable", "Class", "ExternalPackage",
  "Module", "Type", "Component", "Document", "Decision", "Asset",
  "Author", "Subsystem", "Job", "Infra", "Package",
] as const;

export type NodeType = (typeof GRAPH_NODE_TYPES)[number];
export type EdgeType = GraphRelationship;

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
  type: NodeType;
  relationship: EdgeType | string;
}

export interface AnalysisEvidence {
  path: string;
  line: number;
  quote: string;
}

export interface NodeAnalysis {
  summary: string;
  findings: { finding: string; evidence: AnalysisEvidence | null }[];
  dependencies: { id: string; relationship: string; usage: string; evidence: AnalysisEvidence | null }[];
}

export interface BaseGraphFields {
  id: string;
  name: string;
  file_path: string | null;
  line_range: LineRange | null;
  ai_analysis: string;
  metadata?: { ai_analysis: NodeAnalysis };
  commit_history: CommitDetail[];
  direct_dependents: NodeRelation[];
  direct_dependencies: NodeRelation[];
}

export interface BaseGraphNode extends BaseGraphFields {
  type: NodeType;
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

/** A source file as a first-class graph entity — the import graph's endpoints. */
export interface ModuleGraphNode extends BaseGraphNode {
  type: "Module";
  language: string;
  importCount: number;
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

export type GraphNode = StrictGraphNode;
export type NodeStore = Record<string, GraphNode>;

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: EdgeType;
  /** `extracted` = explicit in source; `resolved` = derived by name/import resolution. */
  provenance?: "extracted" | "resolved";
}

export interface EnrichmentCoverage {
  total: number;
  analyzed: number;
  failed: number;
  reason?: string;
}

export interface CompatibilityCoverage {
  supported_files: number;
  source_files: number;
  fraction: number;
  threshold: number;
}

export interface GraphEmbeddings {
  model: string;
  dims: number;
  vectors: Record<string, number[]>;
}

export interface GraphData {
  truncations?: { detail: string }[];
  enrichment?: EnrichmentCoverage;
  compatibility?: CompatibilityCoverage;
  embeddings?: GraphEmbeddings;
  nodes: GraphNode[];
  edges: GraphEdge[];
}
