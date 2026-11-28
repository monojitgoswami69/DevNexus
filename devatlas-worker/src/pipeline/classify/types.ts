import type { ClassifierLimits } from "./limits";
import type { CommitDetail } from "../../../../shared/graph-types";
import type { FrameworkEvidence, TruncationNotice, WorkingNode } from "../types";

export interface Stage2Input {
  limits?: Partial<ClassifierLimits>;
  repoUrl: string;
  repoName: string;
  packageJson: string | null;
  requirementsTxt: string | null;
  pyprojectToml: string | null;
  /** Every file the fetch stage read — including docs, manifests, infra files. */
  allFiles: Record<string, string>;
  /** Every file path seen in the repository tree, including unread binaries/assets. */
  tree: string[];
  /** Commit history to attach to nodes; may be empty. */
  commitHistory: CommitDetail[];
  /** Per-file commit history — only commits that touched each file. */
  fileCommits?: Map<string, CommitDetail[]>;
}

export interface Stage2Output {
  nodes: WorkingNode[];
  frameworkByFile: Record<string, FrameworkEvidence>;
  repoFramework: { framework: string; confidence: number };
  truncations: TruncationNotice[];
}
