import type { ClassifierContext } from "./context";
import { classId, componentId, functionId } from "./identity";
import { excerpt, functionVisibility } from "./metadata";

function declarationId(base: string, startLine: number, exists: (id: string) => boolean): string {
  if (!exists(base)) return base;
  const scoped = `${base}-l${startLine}`;
  let id = scoped;
  for (let occurrence = 2; exists(id); occurrence++) id = `${scoped}-${occurrence}`;
  return id;
}

export function classifyDeclarations(ctx: ClassifierContext) {
  const { stage1, byId, add, link, commitsFor, serviceNodeId, functionsByName, classesByName, classIds, callableIds, testIndex } = ctx;
  for (const parsed of stage1.parsed) {
    const { file, framework } = parsed;
    const componentSpans = new Set(parsed.components.map(c => `${c.name}:${c.span.start}:${c.span.end}`));

    for (const cls of parsed.classes) {
      const id = declarationId(classId(file.path, cls.name), cls.span.start, candidate => byId.has(candidate));
      classIds.set(cls, id);
      const classList = classesByName.get(cls.name) ?? [];
      classList.push({ id, filePath: file.path });
      classesByName.set(cls.name, classList);
      add({
        node: {
          id,
          name: cls.name,
          type: "Class",
          file_path: file.path,
          line_range: { start: cls.span.start, end: cls.span.end },
          ai_analysis: "",
          commit_history: commitsFor(file.path),
          direct_dependents: [],
          direct_dependencies: [],
          visibility: cls.name.startsWith("_") ? "private" : "public",
          extends: cls.extends,
        },
        sourceFile: file.path,
        framework,
        sourceExcerpt: excerpt(file.content, cls.span.start, cls.span.end),      });
      link(serviceNodeId, id, "CONTAINS");
    }

    for (const fn of parsed.functions) {
      // JSX-returning PascalCase declarations are modeled as Component nodes.
      const isComponent = componentSpans.has(`${fn.name}:${fn.span.start}:${fn.span.end}`);
      const id = isComponent ? componentId(file.path, fn.name)
        : declarationId(functionId(file.path, fn.className, fn.name), fn.span.start, candidate => byId.has(candidate));
      callableIds.set(fn, id);
      const list = functionsByName.get(fn.name) ?? [];
      list.push({ id, filePath: file.path, className: fn.className, ...(fn.jsScope ? { jsScope: fn.jsScope } : {}) });
      functionsByName.set(fn.name, list);
      if (isComponent) continue; // emitted below, with its Component metadata

      add({
        node: {
          id,
          name: fn.name,
          type: "Function",
          file_path: file.path,
          line_range: { start: fn.span.start, end: fn.span.end },
          ai_analysis: "",
          commit_history: commitsFor(file.path),
          direct_dependents: [],
          direct_dependencies: [],
          signature: fn.signature,
          visibility: functionVisibility(fn),
          complexity: fn.cyclomatic,
          // Only real, existing test files — never a guessed path.
          tested_by: testIndex.get(fn.name) ?? [],
        },
        sourceFile: file.path,
        framework,
        sourceExcerpt: excerpt(file.content, fn.span.start, fn.span.end),      });

      link(serviceNodeId, id, "CONTAINS");

      // Class -> method
      if (fn.className) {
        const owner = parsed.classes.filter(cls =>
          cls.name === fn.className && cls.span.start <= fn.span.start && cls.span.end >= fn.span.end,
        ).at(-1);
        const clsNodeId = owner && classIds.get(owner);
        if (clsNodeId) link(clsNodeId, id, "HAS_METHOD");
      }
    }
  }
}
