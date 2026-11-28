import type { ClassifierContext } from "./context";
import type { Stage2Output } from "./types";

export function finishGraph(ctx: ClassifierContext): Stage2Output {
  const { truncations, repoFramework, frameworkByFile, working } = ctx;
  if (ctx.duplicateIds.size) {
    truncations.push({
      what: "duplicate node identities", limit: 0, actual: ctx.duplicateIds.size,
      detail: `${ctx.duplicateIds.size} node identities collided; duplicate candidates were omitted (${[...ctx.duplicateIds].slice(0, 5).join(", ").slice(0, 700)}).`,
    });
  }
  let returnedNodes = working;
  if (working.length > ctx.limits.maxNodes) {
    truncations.push({
      what: "graph nodes",
      limit: ctx.limits.maxNodes,
      actual: working.length,
      detail: `Node set truncated to ${ctx.limits.maxNodes}; the returned graph is closed and endpoints without retained handlers are omitted.`,
    });

    // Edges are built before the cap is applied so the classifier can resolve
    // cross-file references globally. Close the returned graph afterward:
    // omitted nodes must not leave dangling dependency metadata, and an API
    // endpoint whose handler fell outside the retained set is not useful on
    // its own, so it is omitted as well.
    const retained = working.slice(0, ctx.limits.maxNodes);
    const retainedIds = new Set(retained.map((item) => item.node.id));
    returnedNodes = retained.filter((item) => {
      if (item.node.type !== "APIEndpoint" || item.node.method === "UNSPECIFIED") return true;
      return item.node.direct_dependencies.some(
        (relation) => relation.relationship === "HANDLES" && relation.type === "Function" && retainedIds.has(relation.id),
      ) || item.node.direct_dependents.some(
        (relation) => relation.relationship === "HANDLES" && relation.type === "Function" && retainedIds.has(relation.id),
      );
    });

    const finalIds = new Set(returnedNodes.map((item) => item.node.id));
    for (const item of returnedNodes) {
      item.node.direct_dependencies = item.node.direct_dependencies.filter((relation) => finalIds.has(relation.id));
      item.node.direct_dependents = item.node.direct_dependents.filter((relation) => finalIds.has(relation.id));
    }
    // Keep Subsystem.memberCount in sync with the members that survived the cap.
    for (const item of returnedNodes) {
      if (item.node.type === "Subsystem") {
        item.node.memberCount = item.node.direct_dependents.length;
      }
    }
  }

  return {
    nodes: returnedNodes,
    frameworkByFile,
    repoFramework,
    truncations,
  };
}
