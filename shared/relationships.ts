export const GRAPH_RELATIONSHIPS = [
  "CALLS", "HANDLES", "READS_FROM", "WRITES_TO", "USES", "HAS_METHOD", "CONTAINS",
  "IMPORTS", "RENDERS", "EXTENDS", "GOVERNS", "AUTHORED", "PART_OF", "RUNS",
  "DEPLOYS", "DEPENDS_ON", "DOCUMENTS",
] as const;

export type GraphRelationship = (typeof GRAPH_RELATIONSHIPS)[number];

export function isGraphRelationship(value: unknown): value is GraphRelationship {
  return GRAPH_RELATIONSHIPS.some((relationship) => relationship === value);
}
