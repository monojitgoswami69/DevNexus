import type { FileParseResult, SourceFile } from "@/lib/pipeline/types";

/** SQLAlchemy declarative base names commonly used for ORM models. */
const ORM_BASES = new Set(["Base", "declarative_base", "db.Model", "Model", "models.Model"]);

// ─── Pydantic / ORM model -> DBTable candidates ──────────────────────────────

/**
 * A SQLAlchemy/ORM model becomes a DBTable candidate with columns read from its
 * real annotated fields.
 *
 * A plain Pydantic BaseModel is deliberately NOT treated as a table: it is a
 * request/response validation schema that usually has no backing storage, and
 * classifying it as a DBTable invents a table that does not exist. Such classes
 * are still emitted as Class nodes by the shared classifier. SQLModel classes
 * are tables only when declared with `table=True` — the same rule SQLModel
 * itself applies.
 */
export function collectPydanticAndOrmModels(result: FileParseResult, file: SourceFile): void {
  for (const cls of result.classes) {
    if (cls.djangoMeta?.abstract || cls.djangoMeta?.proxy) continue;
    const isOrm = cls.bases.some((b) => ORM_BASES.has(b));
    // A SQLModel class is a real table only when declared with table=True.
    // The marker is authoritative even when the class inherits from another
    // SQLModel schema rather than SQLModel itself (e.g. `class Hero(HeroBase,
    // table=True)`), so tableKeyword alone gates it. Without the marker these
    // are request/response schemas — treating them as tables invented DBTable
    // nodes for every Pydantic DTO (observed on real repos: userregister,
    // userupdate, ...).
    const isSqlModelTable = cls.tableKeyword;
    // A plain Pydantic class only maps to a table when it declares one explicitly.
    const declaresTableName = cls.fields.some((f) => f.name === "__tablename__");

    if (!isOrm && !isSqlModelTable && !declaresTableName) continue;
    if (!cls.fields.length) continue;

    // SQLAlchemy models name their table via __tablename__.
    const tableNameField = cls.fields.find((f) => f.name === "__tablename__");
    const tableName = cls.djangoMeta?.dbTable ?? tableNameField?.defaultExpr?.replace(/['"]/g, "") ?? cls.name;

    const columns = cls.fields
      .filter((f) => !f.name.startsWith("__"))
      .map((f) => ({
        name: f.name,
        data_type: (f.typeAnnotation ?? inferOrmType(f.defaultExpr) ?? "unknown").slice(0, 80),
      }));

    if (!columns.length) continue;

    result.tableDefinitions.push({
      tableName,
      engineHint: "SQL",
      columns,
      span: cls.span,
      filePath: file.path,
      origin: "orm",
    });
  }
}

/** `Column(String(255), primary_key=True)` -> "String(255)" or `models.CharField(...)` -> "CharField" */
function inferOrmType(defaultExpr: string | null): string | null {
  if (!defaultExpr) return null;
  // SQLAlchemy: Column(String(255), ...)
  let m = defaultExpr.match(/Column\s*\(\s*([A-Za-z_]\w*(?:\([^)]*\))?)/);
  if (m?.[1]) return m[1];
  // Django: models.CharField(max_length=100) -> CharField
  m = defaultExpr.match(/models\.([A-Za-z_]\w*)\s*\(/);
  if (m?.[1]) return m[1];
  return null;
}
