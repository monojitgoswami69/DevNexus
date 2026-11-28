export interface WorkspaceSearchParams {
  get(name: string): string | null;
  has(name: string): boolean;
}

export function readWorkspaceParams(searchParams: WorkspaceSearchParams) {
  const indexId = searchParams.get('index');
  const demoRequested = searchParams.has('demo');
  return {
    indexId,
    demoRequested,
    key: `${indexId ?? ''}:${demoRequested ? 'demo' : 'default'}`,
  };
}
