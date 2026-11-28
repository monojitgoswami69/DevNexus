import { collectDecisionComments } from "./decision-comments";
import type { FileParseResult, SourceFile } from "@/lib/pipeline/types";
import { parseSource } from "@/lib/pipeline/ast-engine";
import { collectImports } from "./python/imports";
import { collectClasses } from "./python/classes";
import { collectFunctions } from "./python/functions";
import { collectDjangoUrlPatterns } from "./python/django-routes";
import { collectRoutes } from "./python/routes";
import { collectJobs } from "./python/jobs";
import { extractCreateTableDefinitions, extractSqlAccesses } from "@/lib/pipeline/sql-extract";
import { enclosingFunctionName } from "./python/syntax";
import { collectPydanticAndOrmModels } from "./python/models";

export async function parsePython(file: SourceFile): Promise<FileParseResult> {
  const result: FileParseResult = {
    file,
    functions: [], classes: [], imports: [], routes: [], exports: [],
    types: [], components: [], jobs: [],
    tableAccesses: [], tableDefinitions: [],
    framework: "unknown",
    parseErrors: [],
  };

  const parsed = await parseSource(file.content, "python");
  if (!parsed) {
    result.parseErrors.push(`File too large or unparsable: ${file.path}`);
    return result;
  }
  if (parsed.hasErrors) {
    result.parseErrors.push("Syntax errors present; extraction may be incomplete.");
  }

  const { root, tree } = parsed;

  try {
    const comments = collectDecisionComments(root);
    if (comments.length) result.decisionComments = comments;
    collectImports(root, file, result);
    collectClasses(root, file, result);
    collectFunctions(root, file, result);
    collectRoutes(root, file, result);
    collectDjangoUrlPatterns(root, file, result);
    collectJobs(result);
    result.tableAccesses = extractSqlAccesses(root, file.path, enclosingFunctionName);
    result.tableDefinitions.push(...extractCreateTableDefinitions(root, file.path));
    collectPydanticAndOrmModels(result, file);
  } finally {
    tree.delete();
  }

  return result;
}
