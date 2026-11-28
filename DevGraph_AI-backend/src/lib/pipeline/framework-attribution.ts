/**
 * Stage 2a — per-file framework attribution.
 *
 * Attribution is per file, not per repo, so a monorepo containing an Express
 * gateway and a FastAPI service classifies each file correctly. Repo-level
 * dependency manifests only *raise* confidence; the deciding evidence is always
 * code-level (imports, route registrations, decorators).
 *
 * Supported frameworks: express | nodejs | nextjs | fastapi | flask | django.
 */

import type {
  FileParseResult, FrameworkEvidence, FrameworkTag, SupportedFramework,
} from "@/lib/pipeline/types";
import { parseManifest } from './package-manifest';

export interface ManifestContext {
  packageJson: string | null;
  requirementsTxt: string | null;
  pyprojectToml: string | null;
}

interface ManifestSignals {
  hasExpressDep: boolean;
  hasNextjsDep: boolean;
  hasPackageJson: boolean;
  hasFastapiDep: boolean;
  hasFlaskDep: boolean;
  hasDjangoDep: boolean;
}

export function readManifests(ctx: ManifestContext): ManifestSignals {
  let hasExpressDep = false;
  let hasNextjsDep = false;
  const hasPackageJson = !!ctx.packageJson;

  if (ctx.packageJson) {
    try {
      const pkg = parseManifest(ctx.packageJson);
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      hasExpressDep = "express" in deps;
      hasNextjsDep = "next" in deps;
    } catch {
      console.warn('MANIFEST_INVALID: using only code-level framework signals');
    }
  }

  const hasFastapiDep =
    pythonDepPresent(ctx.requirementsTxt, "fastapi") ||
    pythonDepPresent(ctx.pyprojectToml, "fastapi");
  const hasFlaskDep =
    pythonDepPresent(ctx.requirementsTxt, "flask") ||
    pythonDepPresent(ctx.pyprojectToml, "flask");
  const hasDjangoDep =
    pythonDepPresent(ctx.requirementsTxt, "django") ||
    pythonDepPresent(ctx.pyprojectToml, "django");

  return { hasExpressDep, hasNextjsDep, hasPackageJson, hasFastapiDep, hasFlaskDep, hasDjangoDep };
}

function pythonDepPresent(content: string | null, pkg: string): boolean {
  if (!content) return false;
  const target = pkg.toLowerCase();
  for (const line of content.split("\n")) {
    const stripped = line.trim();
    if (!stripped || stripped.startsWith("#")) continue;
    const normalised = stripped
      .toLowerCase()
      .replace(/^["']|["'],?$/g, "")
      .split(/[;[]/, 1).join("")
      .split(/[=<>!~ ]/, 1).join("")
      .trim();
    if (normalised === target) return true;
  }
  return false;
}

// ─── Framework-specific import sources ───────────────────────────────────────

const EXPRESS_IMPORT_SOURCES = new Set(["express", "express-async-handler"]);
const FASTAPI_IMPORT_SOURCES = new Set(["fastapi", "pydantic", "starlette"]);
const FLASK_IMPORT_SOURCES = new Set(["flask"]);
const DJANGO_IMPORT_SOURCES = new Set(["django"]);
const NEXTJS_IMPORT_SOURCES = new Set(["next", "next/server", "next/navigation", "next/headers", "next/link", "next/image", "next/font"]);

// ─── Path-based detection helpers ────────────────────────────────────────────

/** Next.js App Router route files: app/{asterisk}{asterisk}/route.{ts,tsx,js,jsx} */
function isNextJsAppRouterRoute(filePath: string): boolean {
  const parts = filePath.split("/");
  const fileName = parts.at(-1) ?? "";
  const base = fileName.replace(/\.(ts|tsx|js|jsx)$/, "");
  return parts.includes("app") && base === "route";
}

/** Next.js Pages Router API routes: pages/api/{asterisk}{asterisk}/{asterisk}.{ts,tsx,js,jsx} */
function isNextJsPagesApiRoute(filePath: string): boolean {
  const parts = filePath.split("/");
  const idx = parts.indexOf("pages");
  return idx >= 0 && parts[idx + 1] === "api";
}

/** Django URL configuration files: urls.py */
function isDjangoUrlsFile(filePath: string): boolean {
  const fileName = filePath.split("/").pop() ?? "";
  return fileName === "urls.py";
}

// ─── Main attribution ─────────────────────────────────────────────────────────

/**
 * Attributes one file. Returns evidence rather than a bare label so the report
 * can explain *why* a file was classified — important when it goes wrong.
 */
export function attributeFile(
  parsed: FileParseResult,
  manifest: ManifestSignals,
): FrameworkEvidence {
  const signals: string[] = [];
  let express = 0;
  let fastapi = 0;
  let nodejs = 0;
  let nextjs = 0;
  let flask = 0;
  let django = 0;

  const isPython = parsed.file.language === "python";
  const content = parsed.file.content;

  // ── Import evidence ─────────────────────────────────────────────────────────
  for (const imp of parsed.imports) {
    const [root = ""] = imp.source.split("/");
    if (EXPRESS_IMPORT_SOURCES.has(root)) {
      express += 0.5;
      signals.push(`imports '${imp.source}'${imp.isRequire ? " (require)" : ""}`);
    }
    if (FASTAPI_IMPORT_SOURCES.has(root)) {
      const weight = root === "fastapi" ? 0.5 : 0.2;
      fastapi += weight;
      signals.push(`imports '${imp.source}'`);
    }
    if (FLASK_IMPORT_SOURCES.has(root)) {
      flask += 0.5;
      signals.push(`imports '${imp.source}'`);
    }
    if (DJANGO_IMPORT_SOURCES.has(root.split(".")[0] ?? "")) {
      django += 0.4;
      signals.push(`imports '${imp.source}'`);
    }
    if (NEXTJS_IMPORT_SOURCES.has(root)) {
      nextjs += 0.3;
      signals.push(`imports '${imp.source}'`);
    }
  }

  // ── Route registration evidence ─────────────────────────────────────────────
  if (parsed.routes.length) {
    if (isPython) {
      // Decorator-based routes could be FastAPI or Flask.
      // Don't award a strong signal here — imports/construction decide.
      const djangoRoutes = parsed.routes.filter((route) => route.django).length;
      const decoratorRoutes = parsed.routes.length - djangoRoutes;
      if (djangoRoutes) {
        django += 0.8;
        signals.push(`${djangoRoutes} Django URL pattern(s)`);
      }
      if (decoratorRoutes) {
        fastapi += 0.2;
        flask += 0.2;
        signals.push(`${decoratorRoutes} @app/@router decorator route(s)`);
      }
    } else {
      express += 0.3;
      signals.push(`${parsed.routes.length} app/router.<method>() registration(s)`);
    }
  }

  // ── Next.js specific structural markers ─────────────────────────────────────
  if (!isPython) {
    const isAppRoute = isNextJsAppRouterRoute(parsed.file.path);
    const isPagesApi = isNextJsPagesApiRoute(parsed.file.path);

    if (isAppRoute) {
      nextjs += 0.8;
      signals.push("Next.js App Router route file (app/**/route.ts)");
    }
    if (isPagesApi) {
      nextjs += 0.6;
      signals.push("Next.js Pages Router API route (pages/api/**)");
    }

    // Route segment config exports are a strong Next.js signal.
    if (/export\s+(const|let|var)\s+(dynamic|revalidate|runtime|fetchCache|preferredRegion)\b/.test(content)) {
      nextjs += 0.3;
      signals.push("Next.js route segment config export");
    }
  }

  // ── FastAPI specific structural markers ─────────────────────────────────────
  if (isPython) {
    const pydanticModels = parsed.classes.filter((c) =>
      c.bases.some((b) => b === "BaseModel" || b.endsWith(".BaseModel")),
    );
    if (pydanticModels.length) {
      fastapi += 0.25;
      signals.push(`${pydanticModels.length} Pydantic BaseModel class(es)`);
    }

    const dependsCount = parsed.functions.filter((f) =>
      f.params.some((p) => p.defaultExpr?.includes("Depends(")),
    ).length;
    if (dependsCount) {
      fastapi += 0.25;
      signals.push(`${dependsCount} function(s) using Depends() injection`);
    }

    if (/\bFastAPI\s*\(|\bAPIRouter\s*\(/.test(content)) {
      fastapi += 0.3;
      signals.push("constructs FastAPI()/APIRouter()");
    }
  }

  // ── Flask specific structural markers ───────────────────────────────────────
  if (isPython) {
    if (/\bFlask\s*\(/.test(content)) {
      flask += 0.4;
      signals.push("constructs Flask()");
    }
    // Flask-specific helpers that don't appear in FastAPI.
    if (/\brender_template\s*\(|\bjsonify\s*\(|\brequest\.args\b|\brequest\.form\b/.test(content)) {
      flask += 0.2;
      signals.push("uses Flask helpers (render_template/jsonify/request.args)");
    }
    if (/\bflash\s*\(|\bsession\s*\[|@app\.errorhandler\b/.test(content)) {
      flask += 0.15;
      signals.push("uses Flask flash()/session/errorhandler");
    }
  }

  // ── Django specific structural markers ──────────────────────────────────────
  if (isPython) {
    if (isDjangoUrlsFile(parsed.file.path) && content.includes("urlpatterns")) {
      django += 0.8;
      signals.push("Django URL configuration (urls.py with urlpatterns)");
    }
    const djangoModels = parsed.classes.filter((c) =>
      c.bases.some((b) => b === "models.Model" || b.endsWith(".Model")),
    );
    if (djangoModels.length) {
      django += 0.4;
      signals.push(`${djangoModels.length} Django model class(es) (models.Model)`);
    }
    if (/\bfrom\s+django\./.test(content)) {
      django += 0.2;
      signals.push("imports from django.*");
    }
    // Django views / forms
    if (/\bHttpResponse\b|\bJsonResponse\b|\bHttpRequest\b/.test(content)) {
      django += 0.15;
      signals.push("uses Django HttpResponse/JsonResponse/HttpRequest");
    }
  }

  // ── Express specific structural markers ─────────────────────────────────────
  if (!isPython) {
    if (/\bexpress\s*\(\s*\)/.test(content)) {
      express += 0.25;
      signals.push("constructs express()");
    }
    if (/\bexpress\.Router\s*\(/.test(content)) {
      express += 0.25;
      signals.push("constructs express.Router()");
    }
    const chained = parsed.routes.filter((r) => r.handlerNames.length > 1).length;
    if (chained) {
      express += 0.2;
      signals.push(`${chained} route(s) with middleware chain`);
    }

    // ── Plain Node.js: module boundary with no framework routing ─────────────
    if (parsed.exports.length) {
      nodejs += 0.4;
      signals.push(`${parsed.exports.length} module export(s)`);
    }
    if (parsed.functions.length && !parsed.routes.length && !isAppRouterRoute(parsed.file.path)) {
      nodejs += 0.2;
      signals.push("defines functions without route registration");
    }
  }

  // ── Manifest evidence (raises confidence, never decides alone) ──────────────
  if (manifest.hasExpressDep && !isPython && express > 0) {
    express += 0.2;
    signals.push("express present in package.json");
  }
  if (manifest.hasNextjsDep && !isPython && nextjs > 0) {
    nextjs += 0.2;
    signals.push("next present in package.json");
  }
  if (manifest.hasFastapiDep && isPython && fastapi > 0) {
    fastapi += 0.2;
    signals.push("fastapi present in requirements/pyproject");
  }
  if (manifest.hasFlaskDep && isPython && flask > 0) {
    flask += 0.2;
    signals.push("flask present in requirements/pyproject");
  }
  if (manifest.hasDjangoDep && isPython && django > 0) {
    django += 0.2;
    signals.push("django present in requirements/pyproject");
  }

  // ── Resolve ─────────────────────────────────────────────────────────────────
  // A Python file can never be Express/Next.js/Node, and a JS file can never
  // be FastAPI/Flask/Django.
  const scores: Record<SupportedFramework, number> = isPython
    ? { fastapi, flask, django, express: 0, nodejs: 0, nextjs: 0 }
    : { express, nextjs, nodejs, fastapi: 0, flask: 0, django: 0 };

  let best: FrameworkTag = "unknown";
  let bestScore = 0;
  for (const [fw, score] of Object.entries(scores) as [SupportedFramework, number][]) {
    if (score > bestScore) { best = fw; bestScore = score; }
  }

  if (bestScore < 0.3) {
    return {
      framework: "unknown",
      confidence: Math.round(bestScore * 100) / 100,
      signals: signals.length ? signals : ["no framework indicators found"],
    };
  }

  return {
    framework: best,
    confidence: Math.min(1, Math.round(bestScore * 100) / 100),
    signals,
  };
}

function isAppRouterRoute(filePath: string): boolean {
  return isNextJsAppRouterRoute(filePath);
}

/**
 * Repo-level summary derived from the per-file attributions: the framework
 * backing the most files wins. Reported alongside `framework_by_file` so mixed
 * repos are still fully described.
 */
export function summariseFrameworks(
  byFile: Record<string, FrameworkEvidence>,
): { framework: string; confidence: number } {
  const totals = new Map<string, { count: number; confidenceSum: number }>();
  for (const ev of Object.values(byFile)) {
    if (ev.framework === "unknown") continue;
    const cur = totals.get(ev.framework) ?? { count: 0, confidenceSum: 0 };
    cur.count++;
    cur.confidenceSum += ev.confidence;
    totals.set(ev.framework, cur);
  }
  if (!totals.size) return { framework: "unknown", confidence: 0 };

  let bestFw = "unknown";
  let bestCount = 0;
  let bestAvg = 0;
  for (const [fw, t] of totals) {
    const avg = t.confidenceSum / t.count;
    if (t.count > bestCount || (t.count === bestCount && avg > bestAvg)) {
      bestFw = fw; bestCount = t.count; bestAvg = avg;
    }
  }
  return { framework: bestFw, confidence: Math.round(bestAvg * 100) / 100 };
}
