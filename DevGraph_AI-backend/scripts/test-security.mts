import assert from 'node:assert/strict';
import type { StrictGraphNode } from '../src/lib/types';
import type { PipelineJob } from '../src/lib/pipeline/types';
import { fetchFullCommitHistory, parseGithubUrl } from '../src/lib/pipeline/repo-fetch';
import { cancelJob, countActiveJobs, createJob, enrichAuthors, getJob, MAX_ACTIVE_JOBS } from '../src/lib/pipeline/orchestrator';
import { assertSchemaConformance } from '../src/lib/pipeline/stage3-verify';

assert.deepEqual(parseGithubUrl('https://github.com/owner/repo.git'), { owner: 'owner', repo: 'repo' });
assert.deepEqual(parseGithubUrl('git@github.com:owner/repo'), { owner: 'owner', repo: 'repo' });
assert.equal(parseGithubUrl('https://github.com/owner/repo;touch /tmp/pwned'), null);
assert.equal(parseGithubUrl('https://example.com/owner/repo'), null);

const originalFetch = globalThis.fetch;
let requestCount = 0;
globalThis.fetch = async (input: string | URL | Request) => {
  requestCount++;
  const url = String(input);
  if (url.includes('/commits?')) {
    const commits = Array.from({ length: 50 }, (_, index) => ({
      sha: `sha-${index}`,
      commit: { author: { name: 'tester', date: '2026-01-01T00:00:00Z' }, message: `commit ${index}` },
    }));
    return new Response(JSON.stringify(commits), { status: 200 });
  }
  return new Response(JSON.stringify({ files: [{ filename: 'src/index.ts' }] }), { status: 200 });
};

try {
  const history = await fetchFullCommitHistory({ owner: 'owner', repo: 'repo' });
  assert.equal(history.commits.length, 50);
  assert.equal(requestCount, 21, 'one list request plus at most twenty detail requests');
assert.equal(history.fileCommits.get('src/index.ts')?.length, 20);
} finally {
  globalThis.fetch = originalFetch;
}

const cancellable = createJob('https://github.com/owner/repo', 'index-1');
assert.ok(cancelJob(cancellable.id));
assert.equal(getJob(cancellable.id)?.cancelRequested, true);
assert.equal(cancelJob(cancellable.id), null, 'a second cancellation request is rejected');

// Active-job accounting: cancelled jobs do not occupy pipeline slots.
const before = countActiveJobs();
const activeJob = createJob('https://github.com/owner/repo', 'index-2');
assert.equal(countActiveJobs(), before + 1, 'an active job occupies a slot');
assert.ok(cancelJob(activeJob.id));
assert.equal(countActiveJobs(), before, 'a cancelled job frees its slot');
assert.ok(Number.isInteger(MAX_ACTIVE_JOBS) && MAX_ACTIVE_JOBS >= 1, 'MAX_ACTIVE_JOBS is a positive cap');

// Author enrichment: appends ownership nodes + symmetric AUTHORED edges
// from post-Phase-2 fileCommits, and stays schema-conformant.
{
  const schema = assertSchemaConformance;
  const nodes: StrictGraphNode[] = [
    { id: 'srv-x', name: 'svc', type: 'Service', file_path: null, line_range: null, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], language: 'TypeScript', port: null, git_repo: 'https://github.com/x/y' },
    { id: 'mod-a', name: 'a.ts', type: 'Module', file_path: 'a.ts', line_range: { start: 1, end: 9 }, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], language: 'TypeScript', importCount: 0, exportCount: 1 },
    { id: 'mod-b', name: 'b.ts', type: 'Module', file_path: 'b.ts', line_range: { start: 1, end: 3 }, ai_analysis: '', commit_history: [], direct_dependents: [], direct_dependencies: [], language: 'TypeScript', importCount: 0, exportCount: 0 },
  ];
  const job: PipelineJob = { ...createJob('fixture'), id: 'j', result: {
    status: 'success', repo_url: 'fixture', detected_framework: { framework: 'unknown', confidence: 0 },
    framework_by_file: {}, total_files_inspected: 2, nodes, truncations: [], degraded: true, degraded_reasons: [],
    reports: { verification: { passed: true, checked: 3, issues: [], quarantinedIds: [], counts: {} } },
    edges: [{ id: 'e1', source: 'mod-a', target: 'mod-b', label: 'IMPORTS', provenance: 'extracted' }],
    summary: { total_components: 3, functions: 0, endpoints: 0, classes: 0, dependencies: 0, services: 1, db_tables: 0, modules: 2 },
  } };
  assert.ok(job.result);
  const commits = (author: string) => Array.from({ length: 3 }, (_, i) => ({ sha: `s${i}`, author, timestamp: '', message: '', ai_commit_analysis: '' }));
  const fileCommits = new Map([
    ['a.ts', [...commits('alice'), ...commits('bob')]],
    ['b.ts', commits('alice')],
  ]);
  enrichAuthors(job, nodes, fileCommits);
  const authors = nodes.filter((n) => n.type === 'Author');
  assert.equal(authors.length, 2, 'both contributors become Author nodes');
  assert.equal(authors[0].name, 'alice', 'most active author ranks first');
  const alice = authors[0];
  assert.equal(alice.commitCount, 6, 'commit count aggregates across files');
  assert.equal(alice.direct_dependencies.length, 2, 'AUTHORED edges point at owned modules');
  const modA = nodes.find((n) => n.id === 'mod-a');
  assert.ok(modA.direct_dependents.some((d) => d.id === alice.id && d.relationship === 'AUTHORED'), 'AUTHORED symmetry on the module side');
  assert.equal(job.result.edges.filter((e) => e.label === 'AUTHORED').length, 3, 'transport edges extended (alice 2 + bob 1)');
  assert.deepEqual(schema(nodes), [], 'enriched graph stays schema-conformant');
  assert.equal(job.result.summary.total_components, 5, 'summary reflects appended authors');
}

// Native local-directory analysis: path guards.
{
  const { parseLocalPath, isLocalAnalysisEnabled } = await import('../src/lib/pipeline/repo-fetch');
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  assert.equal(isLocalAnalysisEnabled(), true, 'enabled outside production by default');
  process.env.DEVGRAPH_LOCAL_ANALYSIS = '0';
  assert.equal(isLocalAnalysisEnabled(), false, 'explicit 0 disables');
  process.env.DEVGRAPH_LOCAL_ANALYSIS = '1';
  assert.equal(isLocalAnalysisEnabled(), true, 'explicit 1 enables even in production');
  process.env.NODE_ENV = 'production';
  delete process.env.DEVGRAPH_LOCAL_ANALYSIS;
  assert.equal(isLocalAnalysisEnabled(), false, 'disabled in production unless opted in');
  process.env.NODE_ENV = originalNodeEnv ?? 'test';
  delete process.env.DEVGRAPH_LOCAL_ANALYSIS;

  assert.equal(parseLocalPath('/'), null, 'filesystem root rejected');
  assert.equal(parseLocalPath('relative/path'), null, 'relative paths rejected');
  assert.equal(parseLocalPath(''), null);
  assert.equal(parseLocalPath('/nonexistent-directory-xyz'), null, 'missing directories rejected');
  assert.equal(parseLocalPath('/etc/hostname'), null, 'files rejected (must be a directory)');
  const real = parseLocalPath(process.cwd());
  assert.ok(real && real.endsWith('DevGraph_AI-backend'), 'a real directory resolves');
  const tilde = parseLocalPath('~');
  assert.ok(tilde && !tilde.startsWith('~'), '~ expands to the home directory');
}

console.log('Backend security checks passed: GitHub URL validation, bounded commit requests, job-cap accounting, author enrichment, and local-analysis path guards.');
