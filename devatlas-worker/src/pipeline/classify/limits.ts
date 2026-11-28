

// ─── Main ─────────────────────────────────────────────────────────────────────

/** Caps exist to bound cost; every one that fires is reported, never silent. */
export const LIMITS = {
  maxPackages: 60,
  maxNodes: 1500,
  maxModules: 500,        // one per parsed file; mirrors the fetch file cap
  maxDocuments: 80,
  maxAssets: 80,
  maxDecisions: 60,
  maxDecisionAnchorsPerFile: 5,
  maxAuthors: 40,
  maxAuthoredEdgesPerAuthor: 30,
  maxJobs: 40,
  maxInfra: 40,
  maxWorkspaces: 30,
  minSubsystemNodes: 40,  // clusters below this are noise, not subsystems
  maxSubsystems: 25,
  maxSubsystemMembers: 80,
};

export type ClassifierLimits = typeof LIMITS;
