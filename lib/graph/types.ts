import type { GraphHttpMethod } from '../../DevGraph_AI-backend/src/lib/http-methods';
import type { GraphRelationship } from '../../DevGraph_AI-backend/src/lib/relationships';


export type NodeType =
  | 'Service'
  | 'Function'
  | 'APIEndpoint'
  | 'DBTable'
  | 'Class'
  | 'ExternalPackage'
  | 'Module'
  | 'Type'
  | 'Component'
  | 'Document'
  | 'Decision'
  | 'Asset'
  | 'Author'
  | 'Subsystem'
  | 'Job'
  | 'Infra'
  | 'Package';

export type EdgeType = GraphRelationship;

export interface LineRange {
  start: number;
  end: number;
}

export interface CommitHistoryEntry {
  sha: string;
  author: string;
  timestamp: string;
  message: string;
  ai_commit_analysis: string;
}

export interface NodeRelationship {
  id: string;
  name: string;
  type: NodeType;
  relationship: EdgeType | string;
}

// --- UNIVERSAL BASE NODE SCHEMA ---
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

export interface BaseNode {
  id: string;
  name: string;
  file_path: string | null;
  line_range: LineRange | null;
  ai_analysis: string;
  metadata?: { ai_analysis: NodeAnalysis };
  commit_history: CommitHistoryEntry[];
  direct_dependents: NodeRelationship[];
  direct_dependencies: NodeRelationship[];
}

// --- TYPE-SPECIFIC NODE EXTENSIONS (DISCRIMINATED UNIONS) ---
export interface ServiceNode extends BaseNode {
  type: 'Service';
  language: string;
  port: number | null;
  git_repo: string;
}

export interface FunctionNode extends BaseNode {
  type: 'Function';
  signature: string;
  visibility: 'public' | 'private';
  complexity: number;
  tested_by: string[];
}

export interface APIEndpointNode extends BaseNode {
  type: 'APIEndpoint';
  method: GraphHttpMethod;
  path: string;
}

export interface DBTableNode extends BaseNode {
  type: 'DBTable';
  engine: string;
  columns: { name: string; data_type: string }[];
}

export interface ClassNode extends BaseNode {
  type: 'Class';
  visibility: 'public' | 'private';
  extends: string | null;
}

export interface ExternalPackageNode extends BaseNode {
  type: 'ExternalPackage';
  package_name: string;
  version: string;
  registry: string;
}

// --- STRUCTURAL EXPANSION NODES ---

export interface ModuleNode extends BaseNode {
  type: 'Module';
  language: string;
  importCount: number;
  exportCount: number;
}

export interface TypeNode extends BaseNode {
  type: 'Type';
  kind: 'interface' | 'type' | 'enum';
  exported: boolean;
  extendsName: string | null;
}

export interface ComponentNode extends BaseNode {
  type: 'Component';
  framework: string;
  exported: boolean;
  signature: string;
  complexity: number;
}

// --- KNOWLEDGE-LAYER NODES ---

export interface DocumentNode extends BaseNode {
  type: 'Document';
  docKind: string;
  title: string;
}

export interface DecisionNode extends BaseNode {
  type: 'Decision';
  source: 'adr' | 'comment';
  title: string;
}

export interface AssetNode extends BaseNode {
  type: 'Asset';
  assetKind: string;
}

export interface AuthorNode extends BaseNode {
  type: 'Author';
  displayName: string;
  commitCount: number;
}

export interface SubsystemNode extends BaseNode {
  type: 'Subsystem';
  label: string;
  memberCount: number;
}

// --- ENTRYPOINT & PLATFORM NODES ---

export interface JobNode extends BaseNode {
  type: 'Job';
  jobKind: 'cron' | 'queue';
  schedule: string | null;
}

export interface InfraNode extends BaseNode {
  type: 'Infra';
  infraKind: 'docker' | 'compose' | 'terraform' | 'k8s';
  resources: string[];
}

export interface PackageNode extends BaseNode {
  type: 'Package';
  manager: 'npm' | 'cargo' | 'go';
  version: string;
}

export type GraphNode =
  | ServiceNode
  | FunctionNode
  | APIEndpointNode
  | DBTableNode
  | ClassNode
  | ExternalPackageNode
  | ModuleNode
  | TypeNode
  | ComponentNode
  | DocumentNode
  | DecisionNode
  | AssetNode
  | AuthorNode
  | SubsystemNode
  | JobNode
  | InfraNode
  | PackageNode;

export type NodeStore = Record<string, GraphNode>;

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: EdgeType;
  /** `extracted` = explicit in source; `resolved` = derived by name/import resolution. */
  provenance?: 'extracted' | 'resolved';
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

export interface GraphData {
  truncations?: { detail: string }[];
  enrichment?: EnrichmentCoverage;
  compatibility?: CompatibilityCoverage;
  nodes: GraphNode[];
  edges: GraphEdge[];
}
