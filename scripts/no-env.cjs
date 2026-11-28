// Test-only preload. Use together with `env -i`; it blocks automatic dotenv
// file reads in Next.js and child Node workers without touching the real files.
// Not a sandbox or a replacement for deployment secret management.
const fs = require('node:fs');
const { basename } = require('node:path');
const { fileURLToPath } = require('node:url');
const { syncBuiltinESMExports } = require('node:module');
function blocked(path) {
  if (typeof path === 'number') return false;
  const name = basename(path instanceof URL ? fileURLToPath(path) : String(path));
  return name === '.env' || name.startsWith('.env.') || name === '.myenv';
}
function missing() {
  const error = new Error('Environment-file access disabled for isolated checks');
  error.code = 'ENOENT';
  return error;
}
for (const name of ['readFileSync', 'openSync', 'statSync']) {
  const original = fs[name];
  fs[name] = function (path, ...args) {
    if (blocked(path)) throw missing();
    return original.call(this, path, ...args);
  };
}
for (const name of ['readFile', 'open', 'stat']) {
  const original = fs[name];
  fs[name] = function (path, ...args) {
    if (blocked(path)) return process.nextTick(() => args[args.length - 1](missing()));
    return original.call(this, path, ...args);
  };
  const promiseOriginal = fs.promises[name];
  fs.promises[name] = async function (path, ...args) {
    if (blocked(path)) throw missing();
    return promiseOriginal.call(this, path, ...args);
  };
}
syncBuiltinESMExports();
