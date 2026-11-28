/** The edge set carries both directions of every relationship. */
export function compactGraph<G extends { nodes: readonly { direct_dependencies: unknown; direct_dependents: unknown }[]; edges: readonly unknown[] }>(graph: G) {
  const nodes = graph.nodes.map(({ direct_dependencies: _dependencies, direct_dependents: _dependents, ...node }) => node);
  return { ...graph, nodes };
}
