import type { ClassifierContext } from "./context";
import { componentId, moduleId, typeId } from "./identity";
import { resolvePythonModule } from "./python-module";
import { resolveModule } from "./resolution";

export function classifyStructure(ctx: ClassifierContext) {
  const { stage1, truncations, byId, add, link, commitsFor, serviceNodeId, classesByName, classIds, moduleByPath, allFilePaths, aliasesFor } = ctx;
  // ── Class inheritance (EXTENDS) ─────────────────────────────────────────────
  for (const parsed of stage1.parsed) {
    for (const cls of parsed.classes) {
      if (!cls.extends) continue;
      const sourceId = classIds.get(cls);
      if (!sourceId) continue;
      const candidates = classesByName.get(cls.extends);
      if (!candidates?.length) continue;
      const sameFile = candidates.find((c) => c.filePath === parsed.file.path);
      const target = sameFile ?? (candidates.length === 1 ? candidates[0] : undefined);
      if (target && target.id !== sourceId) link(sourceId, target.id, "EXTENDS");
    }
  }

  // ── Modules (the import graph) ──────────────────────────────────────────────
  let modulesCreated = 0;
  for (const parsed of stage1.parsed) {
    if (modulesCreated >= ctx.limits.maxModules) {
      truncations.push({
        what: "modules",
        limit: ctx.limits.maxModules,
        actual: stage1.parsed.length,
        detail: `Only the first ${ctx.limits.maxModules} parsed files became Module nodes.`,
      });
      break;
    }
    const { file, framework } = parsed;
    const id = moduleId(file.path);
    if (byId.has(id)) continue;
    moduleByPath.set(file.path, id);
    const moduleLanguage = file.language === "python" ? "Python"
      : file.language === "typescript" ? "TypeScript"
      : file.language === "tsx" ? "TSX"
      : "JavaScript";
    add({
      node: {
        id,
        name: file.path.split("/").pop() ?? file.path,
        type: "Module",
        file_path: file.path,
        line_range: { start: 1, end: file.content.split("\n").length },
        ai_analysis: "",
        commit_history: commitsFor(file.path),
        direct_dependents: [],
        direct_dependencies: [],
        language: moduleLanguage,
        importCount: parsed.imports.length,
        exportCount: parsed.exports.length,
      },
      sourceFile: file.path,
      framework,
      sourceExcerpt: "",
    });
    link(serviceNodeId, id, "CONTAINS");
    modulesCreated++;
  }
  // IMPORTS edges — resolved internal imports between Module nodes.
  for (const parsed of stage1.parsed) {
    const sourceId = moduleByPath.get(parsed.file.path);
    if (!sourceId) continue;
    for (const imp of parsed.imports) {
      const python = parsed.file.language === "python";
      const target = python
        ? resolvePythonModule(imp.source, parsed.file.path, allFilePaths)
        : resolveModule(imp.source, parsed.file.path, allFilePaths, aliasesFor(parsed.file.path));
      const paths = [target];
      if (python) {
        const prefix = imp.source.endsWith(".") ? imp.source : imp.source + ".";
        for (const member of imp.names) {
          if (member !== "*") paths.push(resolvePythonModule(prefix + member, parsed.file.path, allFilePaths));
        }
      }
      for (const path of new Set(paths)) {
        const id = path ? moduleByPath.get(path) : undefined;
        if (id && id !== sourceId) link(sourceId, id, "IMPORTS");
      }
    }
  }

  // ── Types (interfaces, type aliases, enums) ────────────────────────────────
  const typesByName = new Map<string, { id: string; filePath: string }[]>();
  for (const parsed of stage1.parsed) {
    const { file, framework } = parsed;
    for (const t of parsed.types) {
      const id = typeId(file.path, t.name);
      const list = typesByName.get(t.name) ?? [];
      list.push({ id, filePath: file.path });
      typesByName.set(t.name, list);
      add({
        node: {
          id,
          name: t.name,
          type: "Type",
          file_path: file.path,
          line_range: { start: t.span.start, end: t.span.end },
          ai_analysis: "",
          commit_history: commitsFor(file.path),
          direct_dependents: [],
          direct_dependencies: [],
          kind: t.kind,
          exported: t.exported,
          extendsName: t.extendsName,
        },
        sourceFile: file.path,
        framework,
        sourceExcerpt: "",
      });
      link(serviceNodeId, id, "CONTAINS");
    }
  }
  for (const parsed of stage1.parsed) {
    for (const t of parsed.types) {
      if (!t.extendsName) continue;
      const sourceId = typeId(parsed.file.path, t.name);
      const candidates = typesByName.get(t.extendsName);
      if (!candidates?.length) continue;
      const sameFile = candidates.find((c) => c.filePath === parsed.file.path);
      const target = sameFile ?? (candidates.length === 1 ? candidates[0] : undefined);
      if (target && target.id !== sourceId) link(sourceId, target.id, "EXTENDS");
    }
  }

  // ── Components (JSX entities; replace their Function nodes) ────────────────
  const componentsByName = new Map<string, { id: string; filePath: string }[]>();
  for (const parsed of stage1.parsed) {
    const { file, framework } = parsed;
    for (const cmp of parsed.components) {
      const id = componentId(file.path, cmp.name);
      const cmpList = componentsByName.get(cmp.name) ?? [];
      cmpList.push({ id, filePath: file.path });
      componentsByName.set(cmp.name, cmpList);
      add({
        node: {
          id,
          name: cmp.name,
          type: "Component",
          file_path: file.path,
          line_range: { start: cmp.span.start, end: cmp.span.end },
          ai_analysis: "",
          commit_history: commitsFor(file.path),
          direct_dependents: [],
          direct_dependencies: [],
          framework: "react",
          exported: cmp.exported,
          signature: cmp.signature,
          complexity: cmp.complexity,
        },
        sourceFile: file.path,
        framework,
        sourceExcerpt: "",
      });
      link(serviceNodeId, id, "CONTAINS");
    }
  }
  for (const parsed of stage1.parsed) {
    for (const cmp of parsed.components) {
      const sourceId = componentId(parsed.file.path, cmp.name);
      for (const refName of cmp.referencedComponents) {
        const candidates = componentsByName.get(refName);
        if (!candidates?.length) continue;
        const sameFile = candidates.find((c) => c.filePath === parsed.file.path);
        const target = sameFile ?? (candidates.length === 1 ? candidates[0] : undefined);
        if (target && target.id !== sourceId) link(sourceId, target.id, "RENDERS");
      }
    }
  }
}
