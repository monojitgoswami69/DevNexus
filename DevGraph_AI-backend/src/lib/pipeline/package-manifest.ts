export class ManifestError extends Error {
  readonly code = 'MANIFEST_INVALID';
}

function record(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function parseManifest(text: string) {
  const value: unknown = JSON.parse(text);
  if (!record(value)) throw new ManifestError('Expected a package manifest object');
  const deps = (v: unknown): Record<string, string> => {
    if (v === undefined) return {};
    if (!record(v)) throw new ManifestError('Invalid dependency map');
    return Object.fromEntries(Object.entries(v).map(([name, version]) => {
      if (typeof version !== 'string') throw new ManifestError('Invalid dependency version');
      return [name, version];
    }));
  };
  if ((value.name !== undefined && typeof value.name !== 'string') ||
      (value.version !== undefined && typeof value.version !== 'string')) throw new ManifestError('Invalid package metadata');
  return { name: value.name, version: value.version, workspaces: value.workspaces,
    dependencies: deps(value.dependencies), devDependencies: deps(value.devDependencies) };
}
