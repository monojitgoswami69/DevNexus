import type { ClassifierContext } from "./context";
import { jobId } from "./identity";
import { resolveFunction } from "./resolution";

export function classifyJobs(ctx: ClassifierContext) {
  const { stage1, truncations, byId, add, link, commitsFor, serviceNodeId, functionsByName, importBindings } = ctx;
  // ── Jobs (cron / queue entrypoints) ────────────────────────────────────────
  let jobsCreated = 0;
  outerJobs:
  for (const parsed of stage1.parsed) {
    for (const j of parsed.jobs) {
      if (jobsCreated >= ctx.limits.maxJobs) {
        truncations.push({
          what: "jobs",
          limit: ctx.limits.maxJobs,
          actual: jobsCreated + 1,
          detail: `Only the first ${ctx.limits.maxJobs} detected jobs became Job nodes.`,
        });
        break outerJobs;
      }
      const id = jobId(parsed.file.path, j.name);
      if (byId.has(id)) continue;
      add({
        node: {
          id,
          // Dynamic registration arguments (new URL(...), template strings) can
          // produce long raw names — keep them bounded.
          name: j.name.slice(0, 80),
          type: "Job",
          file_path: j.filePath,
          line_range: { start: j.span.start, end: j.span.end },
          ai_analysis: "",
          commit_history: commitsFor(j.filePath),
          direct_dependents: [],
          direct_dependencies: [],
          jobKind: j.kind,
          schedule: j.schedule,
        },
        sourceFile: j.filePath,
        framework: parsed.framework,
        sourceExcerpt: "",
      });
      link(serviceNodeId, id, "CONTAINS");
      if (j.handlerName) {
        const handlerId = resolveFunction(functionsByName, j.handlerName, j.filePath, importBindings);
        if (handlerId) link(id, handlerId, "RUNS");
      }
      jobsCreated++;
    }
  }
}
