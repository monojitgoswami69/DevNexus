import type { ClassifierContext } from "./context";
import { excerpt, normaliseMethod } from "./metadata";
import { endpointId } from "./identity";
import { resolveFunction, resolveModule } from "./resolution";
import { djangoViewResolver } from "./django-views";

export function classifyEndpoints(ctx: ClassifierContext) {
  const { stage1, add, link, commitsFor, serviceNodeId, functionsByName, importBindings } = ctx;
  // ── APIEndpoints, with real HANDLES edges to their handler functions ────────
  // Slugs are display-friendly but lossy. Retain the first existing ID and
  // distinguish subsequent registrations only when the literal identity differs.
  let resolveDjangoView: ReturnType<typeof djangoViewResolver> | undefined;
  const routesBySlug = new Map<string, Map<string, string>>();
  const parsedByPath = new Map(stage1.parsed.map(parsed => [parsed.file.path, parsed]));
  const parsedPaths = new Set(parsedByPath.keys());
  for (const parsed of stage1.parsed) {
    const { file, framework } = parsed;

    for (const route of parsed.routes) {
      const method = normaliseMethod(route.method);
      if (!method) continue;

      const { django } = route;
      const djangoView = django ? (resolveDjangoView ??= djangoViewResolver(ctx))(django.view, file.path) : null;
      if (djangoView?.mount) continue;
      const baseId = endpointId(method, route.routePath, file.path);
      const identities = routesBySlug.get(baseId) ?? new Map<string, string>();
      const identity = JSON.stringify([file.path, method, route.routePath, django?.offset ?? null]);
      const id = identities.get(identity) ?? (identities.size ? `${baseId}--${identities.size + 1}` : baseId);
      identities.set(identity, id);
      routesBySlug.set(baseId, identities);
      add({
        ...(route.receiver === "nextjs" ? { allowUnresolvedHandler: true } : {}),
        node: {
          id,
          name: `${method} ${route.routePath}`,
          type: "APIEndpoint",
          file_path: file.path,
          line_range: { start: route.span.start, end: route.span.end },
          ai_analysis: "",
          commit_history: commitsFor(file.path),
          direct_dependents: [],
          direct_dependencies: [],
          method,
          path: route.routePath,
        },
        sourceFile: file.path,
        framework,
        sourceExcerpt: excerpt(file.content, route.span.start, route.span.end),      });

      link(serviceNodeId, id, "CONTAINS");

      // FastAPI: the decorated function IS the handler — unambiguous.
      // Express: named handler arguments, resolved same-file first.
      const handlerNames = route.decoratedFunctionName
        ? [route.decoratedFunctionName]
        : route.handlerNames;

      if (djangoView) {
        if (djangoView.target && ctx.byId.has(djangoView.target)) link(id, djangoView.target, "HANDLES");
      } else {
        for (const handlerName of handlerNames) {
          let target: string | null;
          if (route.receiver === "nextjs") {
            const importedPath = importBindings.get(file.path)?.get(handlerName);
            const handlerFile = route.handlerSource
              ? resolveModule(route.handlerSource, file.path, parsedPaths, ctx.aliasesFor(file.path))
              : importedPath ?? file.path;
            const imported = importedPath && !route.handlerSource
              ? parsed.imports.flatMap(imp => imp.jsBindings ?? []).find(binding => binding.local === handlerName)
              : undefined;
            const symbol = imported?.imported ?? handlerName;
            const registered = handlerFile ? parsedByPath.get(handlerFile) : undefined;
            const candidates = registered?.functions.filter(fn =>
              !fn.className && !fn.jsScope?.parentPath.length && (
                handlerFile === file.path ? fn.name === symbol : fn.js?.exportedNames.includes(symbol)
              ));
            target = candidates?.length === 1 ? ctx.callableIds.get(candidates[0]!) ?? null : null;
          } else {
            target = resolveFunction(functionsByName, handlerName, file.path, importBindings, ctx.importedSymbolBindings);
          }
          if (target && ctx.byId.has(target)) link(id, target, "HANDLES");
        }
      }

      // An inline arrow handler is the route's terminal handler and has no
      // named declaration to point at. It is real code with a real line range,
      // so it becomes its own Function node — otherwise the endpoint's actual
      // behaviour would be absent from the graph even when named middleware
      // resolved successfully.
      if (route.hasInlineHandler) {
        const inlineId = `fn-inline-${id.slice('api-'.length)}`;
        add({
          node: {
            id: inlineId,
            name: `${method} ${route.routePath} (inline handler)`,
            type: "Function",
            file_path: file.path,
            line_range: { start: route.span.start, end: route.span.end },
            ai_analysis: "",
            commit_history: commitsFor(file.path),
            direct_dependents: [],
            direct_dependencies: [],
            signature: `(inline handler for ${method} ${route.routePath})`,
            visibility: "private",
            complexity: 1,
            tested_by: [],
          },
          sourceFile: file.path,
          framework,
          sourceExcerpt: excerpt(file.content, route.span.start, route.span.end),        });
        link(serviceNodeId, inlineId, "CONTAINS");
        link(id, inlineId, "HANDLES");
      }
    }
  }
}
