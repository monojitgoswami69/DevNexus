export const GRAPH_HTTP_METHODS = [
  "GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS", "CONNECT", "TRACE", "ANY", "UNSPECIFIED",
] as const;

export type GraphHttpMethod = (typeof GRAPH_HTTP_METHODS)[number];

export function isGraphHttpMethod(value: unknown): value is GraphHttpMethod {
  return GRAPH_HTTP_METHODS.some((method) => method === value);
}
