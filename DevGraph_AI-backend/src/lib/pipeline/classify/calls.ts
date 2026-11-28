import type { JsCall } from "@/lib/pipeline/types";
import type { ClassifierContext } from "./context";
import { pythonCallResolver } from "./python-calls";
import { resolveModule } from "./resolution";

export function classifyCalls(ctx: ClassifierContext) {
  const { stage1, link, callableIds } = ctx;
  const resolvePythonCall = pythonCallResolver(ctx);
  const resolveJavaScriptCall = javaScriptCallResolver(ctx);
  // ── Function -> Function CALLS edges ────────────────────────────────────────
  for (const parsed of stage1.parsed) {
    for (const fn of parsed.functions) {
      const callerId = callableIds.get(fn)!; // registered in the declaration pass
      const targets = parsed.file.language === "python"
        ? fn.callees.map((callee) => resolvePythonCall(callee, parsed.file.path, fn))
        : (fn.js?.calls ?? []).map((call) => resolveJavaScriptCall(call, parsed.file.path));
      for (const target of targets) {
        if (target && target !== callerId) link(callerId, target, "CALLS");
      }
    }
  }

  // ── FastAPI Depends() -> USES edges ─────────────────────────────────────────
  for (const parsed of stage1.parsed) {
    if (parsed.framework !== "fastapi") continue;
    for (const fn of parsed.functions) {
      const callerId = callableIds.get(fn)!; // registered in the declaration pass
      for (const param of fn.params) {
        const m = param.defaultExpr?.match(/Depends\s*\(\s*([A-Za-z_][\w.]*)\s*\)/);
        if (!m?.[1]) continue;
        const targetId = resolvePythonCall(m[1], parsed.file.path);
        if (targetId) link(callerId, targetId, "USES");
      }
    }
  }
}

function javaScriptCallResolver({ stage1, callableIds, allFilePaths, aliasesFor }: ClassifierContext) {
  const declarations = new Map<string, Map<number, string>>();
  const exports = new Map<string, Map<string, string | null>>();
  const modules = new Map<string, Map<string, string | null>>();
  for (const { file, functions } of stage1.parsed) {
    const byOffset = new Map<number, string>();
    const byExport = new Map<string, string | null>();
    for (const fn of functions) {
      const id = callableIds.get(fn);
      if (!id || !fn.js) continue;
      byOffset.set(fn.js.declaration, id);
      for (const name of fn.js.exportedNames) byExport.set(name, byExport.has(name) ? null : id);
    }
    declarations.set(file.path, byOffset);
    exports.set(file.path, byExport);
  }

  return (call: JsCall, fromFile: string): string | null => {
    if (call.kind === "local") return declarations.get(fromFile)?.get(call.declaration) ?? null;
    const sources = modules.get(fromFile) ?? new Map<string, string | null>();
    if (!sources.has(call.source)) {
      sources.set(call.source, resolveModule(call.source, fromFile, allFilePaths, aliasesFor(fromFile)));
      modules.set(fromFile, sources);
    }
    const target = sources.get(call.source);
    return target ? exports.get(target)?.get(call.member) ?? null : null;
  };
}
