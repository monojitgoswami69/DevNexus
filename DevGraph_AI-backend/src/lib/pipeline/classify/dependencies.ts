import type { ClassifierContext } from "./context";
import { collectPackages, externalImport, packageKey } from "./packages";
import { packageId } from "./identity";
import type { FrameworkTag } from "@/lib/pipeline/types";

export function classifyDependencies(ctx: ClassifierContext) {
  const { stage1, input, truncations, repoFramework, byId, add, link, serviceNodeId, callableIds } = ctx;
  // ── ExternalPackages from manifests, with versions that are real ────────────
  const packages = collectPackages(input, stage1);
  if (packages.length > ctx.limits.maxPackages) {
    truncations.push({
      what: "external packages",
      limit: ctx.limits.maxPackages,
      actual: packages.length,
      detail: `Only the first ${ctx.limits.maxPackages} declared dependencies were turned into ExternalPackage nodes.`,
    });
  }

  const packageIds = new Map<string, string>();
  for (const pkg of packages.slice(0, ctx.limits.maxPackages)) {
    const baseId = packageId(pkg.name);
    let id = baseId;
    for (let occurrence = 2; byId.has(id); occurrence++) id = `${baseId}-${occurrence}`;
    packageIds.set(packageKey(pkg.name, pkg.registry), id);
    add({
      node: {
        id,
        name: pkg.name,
        type: "ExternalPackage",
        // Schema: file_path is null for ExternalPackage.
        file_path: null,
        line_range: null,
        ai_analysis: "",
        commit_history: [],
        direct_dependents: [],
        direct_dependencies: [],
        package_name: pkg.name,
        version: pkg.version,
        registry: pkg.registry,
      },
      sourceFile: null,
      framework: repoFramework.framework as FrameworkTag,
      sourceExcerpt: "",    });
    link(serviceNodeId, id, "USES");
  }

  // Import -> package USES edges. The edge is attributed to the functions that
  // actually reference one of the imported bindings; attributing it to an
  // arbitrary function in the file would invent a dependency that is not real.
  const files = new Set(input.tree);
  for (const parsed of stage1.parsed) {
    for (const imp of parsed.imports) {
      const external = externalImport(imp, parsed, files);
      const pid = external && packageIds.get(packageKey(external.name, external.registry));
      if (!pid || !external) continue;

      // Bindings this import introduced. With none (bare `import "x"`), only
      // the module-level relationship is knowable.
      const bindings = imp.names.length ? imp.names : [external.name];

      let attributed = false;
      for (const fn of parsed.functions) {
        const usesBinding = bindings.some(
          (b) => fn.callees.includes(b) || fn.callees.some((c) => c.startsWith(`${b}.`)),
        );
        if (!usesBinding) continue;
        link(callableIds.get(fn)!, pid, "USES"); // same identity as CALLS
        attributed = true;
      }

      // No function demonstrably uses it — record it at the service level.
      if (!attributed) link(serviceNodeId, pid, "USES");
    }
  }
}
