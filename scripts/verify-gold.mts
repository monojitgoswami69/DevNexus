// Verification is read-only. A proposed amendment captures one fixture twice
// and writes a candidate outside the gold directory for manual diff/review.
// Child processes use their own package's tsconfig, isolated HOME and synthetic providers.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, constants, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const backend = fileURLToPath(new URL('../DevGraph_AI-backend/', import.meta.url));
const gold = join(backend, 'fixtures', '__gold__');
const args = process.argv.slice(2);
const candidate = args.length === 3 && args[0] === '--candidate';
assert.ok(candidate || !args.length, 'Usage: verify-gold.mts [--candidate fixture existing-output-directory]');
const fixture = args[1];
const destination = candidate ? realpathSync(args[2]!) : undefined;
if (destination) {
  const protectedDir = realpathSync(join(backend, 'fixtures'));
  assert.ok(destination !== protectedDir && !destination.startsWith(protectedDir + sep), 'Write candidates outside the fixtures tree');
  assert.ok(fixture && /^[\w-]+$/.test(fixture) && fixture !== '__gold__', 'Expected a fixture directory name');
}
const temp = mkdtempSync(join(tmpdir(), 'devgraph-gold-'));

function capture(label: string) {
  const scratch = join(temp, label);
  const output = join(scratch, 'output');
  mkdirSync(output, { recursive: true });
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/gold-pipeline.mts', scratch, output, ...(candidate && fixture ? [fixture] : [])], {
    cwd: backend, stdio: ['ignore', 'pipe', 'inherit'], timeout: 90_000,
    env: { PATH: process.env.PATH, HOME: scratch, SystemRoot: process.env.SystemRoot, TZ: 'UTC', LC_ALL: 'C',
      GIT_CONFIG_NOSYSTEM: '1', GIT_CEILING_DIRECTORIES: scratch, NODE_ENV: 'test',
      DEVGRAPH_DISABLE_DOTENV: '1', DEVGRAPH_LOCAL_ANALYSIS: '1', GEMINI_API_KEYS: 'synthetic-test-key',
      AUTH_SECRET: 'synthetic-gold-session-secret' },
  });
  return output;
}
function compareDirectories(expected: string, actual: string) {
  const names = readdirSync(expected).sort();
  assert.deepEqual(readdirSync(actual).sort(), names, 'gold snapshot inventory changed');
  for (const name of names) {
    const before = readFileSync(join(expected, name));
    const after = readFileSync(join(actual, name));
    if (before.equals(after)) continue;
    const a = before.toString().split('\n'), b = after.toString().split('\n');
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    throw new Error(`${name}:${i + 1}: gold mismatch\nexpected: ${a[i]?.slice(0, 400)}\nreceived: ${b[i]?.slice(0, 400)}`);
  }
  return names;
}
try {
  const actual = capture('first');
  const names = compareDirectories(candidate ? capture('independent') : gold, actual);
  if (destination) {
    assert.deepEqual(names, [`${fixture}.json`]);
    for (const name of names) copyFileSync(join(actual, name), join(destination, name), constants.COPYFILE_EXCL);
  }
  console.log(`Gold ${candidate ? 'candidate captured twice for review' : 'verified byte-for-byte'}: ${names.join(', ')}`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
