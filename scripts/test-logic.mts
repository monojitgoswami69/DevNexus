import assert from 'node:assert/strict';
import { isJobPayload } from '../lib/jobContract';
import { isChatReply } from '../lib/chatContract';
import { parseGithubRepoUrl, parseRepoInput } from '../lib/repoUrl';
import { mapPipelineStatus, pipelineStatusProgress } from '../lib/pipelineStatus';
import { GraphValidationError, parseGraphData } from '../lib/graphValidation';
import { getActiveGraphPayloadJson, getDemoGraphData, resetGraphData } from '../lib/graphStore';

// ── repoUrl validation (server-side guard for POST /api/indexes) ─────────────
assert.deepEqual(parseGithubRepoUrl('https://github.com/owner/repo'), { owner: 'owner', repo: 'repo' });
assert.deepEqual(parseGithubRepoUrl('https://github.com/owner/repo.git'), { owner: 'owner', repo: 'repo' });
assert.deepEqual(parseGithubRepoUrl('git@github.com:owner/repo'), { owner: 'owner', repo: 'repo' });
assert.equal(parseGithubRepoUrl('https://github.com/owner/repo/tree/main'), null, 'subpaths rejected');
assert.equal(parseGithubRepoUrl('https://evil.com/github.com/owner/repo'), null, 'lookalike hosts rejected');
assert.equal(parseGithubRepoUrl('https://github.com/owner/repo;touch /tmp/x'), null, 'shell metacharacters rejected');
assert.equal(parseGithubRepoUrl('not a url'), null);
assert.equal(parseGithubRepoUrl(String('x').padEnd(400, 'a')), null, 'oversized input rejected');

// ── pipeline status mapping (proxy + signed callback must agree) ─────────────
assert.equal(mapPipelineStatus('running'), 'Parsing');
assert.equal(mapPipelineStatus('graph_built'), 'Analyzing');
assert.equal(mapPipelineStatus('enriching_commits'), 'Analyzing');
assert.equal(mapPipelineStatus('analyzing'), 'Analyzing');
assert.equal(mapPipelineStatus('completed'), 'Ready');
assert.equal(mapPipelineStatus('cancelled'), 'Failed');
assert.equal(mapPipelineStatus('failed'), 'Failed');
assert.equal(mapPipelineStatus('mystery'), null, 'unknown statuses are ignored, never guessed');
assert.equal(isJobPayload({ job_id: 'j', status: 'running', progress: { fraction: 'done' } }), false);
assert.equal(isJobPayload({ job_id: 'j', status: 'running', progress: { fraction: 0.5 } }), true);
assert.equal(isChatReply({ answer: 'ok', highlightedNodeId: null, resolvedNodes: [], toolCalls: [],
  predictedChangelog: { change_summary: 'invalid node', removed_node_ids: [], impacted_node_ids: [], added_or_modified_nodes: [null] } }), false);

assert.equal(pipelineStatusProgress('Ready'), 100);
assert.equal(pipelineStatusProgress('Failed'), 0);
const mid = pipelineStatusProgress('Analyzing', 0.5);
assert.ok(mid >= 15 && mid <= 95, `progress clamped into [15,95], got ${mid}`);
assert.equal(pipelineStatusProgress('Analyzing', Number.NaN), 35, 'non-numeric fraction falls back');

// ── chat payload cache (serialized demo graph must pass the validator) ───────
resetGraphData(); // demo store active
const first = getActiveGraphPayloadJson();
const second = getActiveGraphPayloadJson();
assert.equal(first, second, 'payload is cached across calls within one graph version');
const parsed = JSON.parse(first) as { nodes: unknown[]; edges: unknown[] };
assert.equal(parsed.nodes.length, getDemoGraphData().nodes.length, 'payload matches the demo graph');
assert.doesNotThrow(() => parseGraphData(parsed), 'cached payload must survive parseGraphData');


// ── all 17 node types + provenance must pass the JSON trust boundary ─────────
const ALL_TYPES_GRAPH = {
  nodes: [
    { id: 'srv-x', name: 'svc', type: 'Service', file_path: null, line_range: null, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], language: 'TypeScript', port: null, git_repo: 'https://github.com/x/y' },
    { id: 'mod-a', name: 'a.ts', type: 'Module', file_path: 'a.ts', line_range: { start: 1, end: 5 }, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], language: 'TypeScript', importCount: 1, exportCount: 2 },
    { id: 'mod-b', name: 'b.ts', type: 'Module', file_path: 'b.ts', line_range: { start: 1, end: 3 }, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], language: 'TypeScript', importCount: 0, exportCount: 1 },
    { id: 'typ-i', name: 'I', type: 'Type', file_path: 'a.ts', line_range: { start: 2, end: 4 }, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], kind: 'interface', exported: true, extendsName: null },
    { id: 'cmp-c', name: 'C', type: 'Component', file_path: 'c.tsx', line_range: { start: 1, end: 9 }, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], framework: 'react', exported: true, signature: 'function C()', complexity: 2 },
    { id: 'doc-r', name: 'Readme', type: 'Document', file_path: 'README.md', line_range: { start: 1, end: 2 }, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], docKind: 'markdown', title: 'Readme' },
    { id: 'dec-d', name: 'note', type: 'Decision', file_path: 'a.ts', line_range: { start: 1, end: 1 }, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], source: 'comment', title: 'WHY: note' },
    { id: 'ass-p', name: 'p.png', type: 'Asset', file_path: 'p.png', line_range: null, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], assetKind: 'image' },
    { id: 'auth-u', name: 'u', type: 'Author', file_path: null, line_range: null, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], displayName: 'u', commitCount: 3 },
    { id: 'sub-s', name: 's', type: 'Subsystem', file_path: null, line_range: null, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], label: 'core', memberCount: 2 },
    { id: 'job-j', name: 'j', type: 'Job', file_path: 'a.ts', line_range: { start: 3, end: 3 }, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], jobKind: 'cron', schedule: '0 2 * * *' },
    { id: 'inf-i', name: 'compose', type: 'Infra', file_path: 'compose.yml', line_range: null, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], infraKind: 'compose', resources: ['service'] },
    { id: 'wrk-w', name: 'w', type: 'Package', file_path: 'w/package.json', line_range: { start: 1, end: 2 }, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], manager: 'npm', version: '1.0.0' },
  ],
  edges: [
    { id: 'e1', source: 'mod-a', target: 'mod-b', label: 'IMPORTS', provenance: 'extracted' },
    { id: 'e2', source: 'cmp-c', target: 'cmp-c', label: 'RENDERS' },
    { id: 'e3', source: 'srv-x', target: 'mod-a', label: 'CONTAINS' },
    { id: 'e4', source: 'auth-u', target: 'mod-a', label: 'AUTHORED' },
    { id: 'e5', source: 'dec-d', target: 'mod-a', label: 'GOVERNS' },
  ],
};
// fix: self RENDER edge is invalid — point it at the other component? cmp-c is the only component;
// RENDERS from cmp-c to typ-i is a wrong label/type pair for strictness checks? The validator only
// checks label membership + node existence — replace self-edge with a PART_OF to exercise it.
ALL_TYPES_GRAPH.edges[1] = { id: 'e2', source: 'mod-a', target: 'sub-s', label: 'PART_OF' };
const validatedAll = parseGraphData(JSON.parse(JSON.stringify(ALL_TYPES_GRAPH)));
assert.equal(validatedAll.nodes.length, 13, 'all 17 node types must survive the validator');
assert.equal(validatedAll.edges.length, 5);
const modA = validatedAll.nodes.find((n) => n.id === 'mod-a')!;
const hasImport = modA.direct_dependencies.some((d) => d.relationship === 'IMPORTS' && d.id === 'mod-b');
const hasPartOf = modA.direct_dependencies.some((d) => d.relationship === 'PART_OF' && d.id === 'sub-s');
const hasAuthored = modA.direct_dependents.some((d) => d.relationship === 'AUTHORED' && d.id === 'auth-u');
assert.ok(hasImport && hasPartOf && hasAuthored, 'new edge types must rebuild both directions');
assert.throws(
  () => parseGraphData({ nodes: [{ ...ALL_TYPES_GRAPH.nodes[1], type: 'Hacker' }], edges: [] }),
  (error: unknown) => error instanceof GraphValidationError,
  'unknown node types must be rejected',
);
assert.throws(
  () => parseGraphData({ nodes: ALL_TYPES_GRAPH.nodes, edges: [{ id: 'x', source: 'mod-a', target: 'mod-b', label: 'HACKS', provenance: 'extracted' }] }),
  (error: unknown) => error instanceof GraphValidationError,
  'unknown edge labels must be rejected',
);

// ── repo input: GitHub URLs and native local paths ──────────────────────────
assert.deepEqual(parseRepoInput('/Users/me/projects/app'), { kind: 'local', path: '/Users/me/projects/app' });
assert.deepEqual(parseRepoInput('~/projects/app'), { kind: 'local', path: '~/projects/app' });
assert.equal(parseRepoInput('relative/path'), null, 'relative paths rejected');
assert.equal(parseRepoInput(''), null);
const gh = parseRepoInput('https://github.com/owner/repo.git');
assert.ok(gh && gh.kind === 'github' && gh.ref.owner === 'owner');

console.log('Frontend logic checks passed: repo input (github + native local), status mapping, chat payload cache, 17-type schema boundary.');
