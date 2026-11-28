import { collectDecisionComments } from "./decision-comments";
import type { FileParseResult, SourceFile } from "@/lib/pipeline/types";
import { parseSource } from "@/lib/pipeline/ast-engine";
import { collectImports } from "./js-ts/imports";
import { collectClasses } from "./js-ts/classes";
import { collectComponents, collectTypes } from "./js-ts/components";
import { collectFunctions } from "./js-ts/functions";
import { collectExports } from "./js-ts/exports";
import { collectNextJsRouteHandlers, collectRoutes } from "./js-ts/routes";
import { collectJobs } from "./js-ts/jobs";
import { extractCreateTableDefinitions, extractSqlAccesses } from "@/lib/pipeline/sql-extract";
import { enclosingFunctionName } from "./js-ts/syntax";
import { collectOrmModels, collectOrmQueryAccess } from "./js-ts/database";

export async function parseJsTs(file: SourceFile): Promise<FileParseResult> {
  const result: FileParseResult = {
    file,
    functions: [], classes: [], imports: [], routes: [], exports: [],
    types: [], components: [], jobs: [],
    tableAccesses: [], tableDefinitions: [],
    framework: "unknown",
    parseErrors: [],
  };

  const parsed = await parseSource(file.content, file.language);
  if (!parsed) {
    result.parseErrors.push(`File too large or unparsable: ${file.path}`);
    return result;
  }
  if (parsed.hasErrors) {
    // A partial tree is still useful — tree-sitter recovers around errors.
    result.parseErrors.push("Syntax errors present; extraction may be incomplete.");
  }

  const { root, tree } = parsed;
  const lines = file.content.split("\n");

  try {
    const comments = collectDecisionComments(root);
    if (comments.length) result.decisionComments = comments;
    collectImports(root, file, result);
    collectClasses(root, file, result);
    collectTypes(root, file, result);
    collectFunctions(root, file, result, lines);
    collectComponents(root, file, result, lines);
    collectExports(root, file, result);
    collectRoutes(root, file, result);
    collectNextJsRouteHandlers(root, file, result);
    collectJobs(root, file, result);
    result.tableAccesses = extractSqlAccesses(root, file.path, (n) => enclosingFunctionName(n));
    result.tableAccesses.push(...collectOrmQueryAccess(root, file.path, (n) => enclosingFunctionName(n)));
    result.tableDefinitions = extractCreateTableDefinitions(root, file.path);
    collectOrmModels(root, file, result);
  } finally {
    tree.delete();
  }

  return result;
}
