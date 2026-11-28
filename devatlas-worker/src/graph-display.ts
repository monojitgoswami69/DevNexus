import type { StrictGraphNode } from "../../DevGraph_AI-backend/src/lib/types";

function clip(value: string, limit: number): string {
  if (value.length <= limit) return value;
  return value.slice(0, limit - 1).replace(/[\ud800-\udbff]$/u, "") + "…";
}

/** Bound display data from source while keeping graph identity and locations intact. */
export function boundGraphDisplay(node: StrictGraphNode): boolean {
  let shortened = false;
  const text = (value: string, limit = 20_000) => {
    if (value.length > limit) shortened = true;
    return clip(value, limit);
  };
  const list = <T>(values: T[], limit: number) => {
    if (values.length <= limit) return values;
    shortened = true;
    return values.slice(0, limit);
  };
  node.name = text(node.name, 1000);
  switch (node.type) {
    case "Service": node.git_repo = text(node.git_repo); break;
    case "APIEndpoint": node.path = text(node.path); break;
    case "Class": if (node.extends !== null) node.extends = text(node.extends); break;
    case "Function":
      node.signature = text(node.signature);
      node.tested_by = list(node.tested_by, 1000);
      break;
    case "Component": node.signature = text(node.signature); break;
    case "Type": if (node.extendsName !== null) node.extendsName = text(node.extendsName, 500); break;
    case "DBTable":
      node.columns = list(node.columns, 2000);
      break;
    case "ExternalPackage":
      node.package_name = text(node.package_name);
      node.version = text(node.version);
      break;
    case "Document":
    case "Decision": node.title = text(node.title, 500); break;
    case "Author": node.displayName = text(node.displayName, 200); break;
    case "Subsystem": node.label = text(node.label, 200); break;
    case "Job": if (node.schedule !== null) node.schedule = text(node.schedule, 100); break;
    case "Infra": node.resources = list(node.resources, 50).map(resource => text(resource, 200)); break;
    case "Package": node.version = text(node.version, 100); break;
  }
  return shortened;
}
