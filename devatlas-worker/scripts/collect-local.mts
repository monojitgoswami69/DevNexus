import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', 'venv', '__pycache__']);
export function isSafeSourceName(name: string): boolean {
  if (name.startsWith('.') || /(?:^|[._-])(?:env|secrets?|credentials?)(?:[._-]|$)/i.test(name)) return false;
  return /\.(?:[cm]?[jt]sx?|pyi?|md|mdx|rst|ya?ml|tf|txt)$/i.test(name) ||
    ['package.json', 'requirements.txt', 'pyproject.toml', 'tsconfig.json', 'jsconfig.json'].includes(name);
}

/** No dotenv, symlinks, hidden files, generic JSON/configs, or binary inputs. */
export function collectLocalSources(target: string): Record<string, string> {
  const root = resolve(target);
  if (!lstatSync(root).isDirectory() || lstatSync(root).isSymbolicLink()) {
    throw new Error('Expected a local directory, not a symlink.');
  }
  const files: Record<string, string> = Object.create(null);
  let bytes = 0;
  let exhausted = false;
  function visit(dir: string): void {
    if (exhausted) return;
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (exhausted) return;
      if (entry.isSymbolicLink() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && isSafeSourceName(entry.name)) {
        const size = lstatSync(full).size;
        if (size > 400_000) continue;
        // Mirror the production fetch behavior: stop at the budgets instead of
        // throwing, so oversized real repositories remain testable locally.
        if (bytes + size > 20_000_000 || Object.keys(files).length >= 500) {
          exhausted = true;
          return;
        }
        bytes += size;
        files[relative(root, full).split('\\').join('/')] = readFileSync(full, 'utf8');
      }
    }
  }
  visit(root);
  return files;
}
