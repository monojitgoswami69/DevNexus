import assert from "node:assert/strict";
import { runStage1 } from "../src/lib/pipeline/stage1-ast";

const files = {
  "app/(admin)/api/users/route.ts": `export async function GET() { return Response.json([]); }`,
  "app/(marketing)/route.ts": `export async function POST() { return Response.json({ ok: true }); }`,
  "app/index/route.ts": `export const GET = () => {
  function POST() { return Response.json({}); }
  return POST();
};`,
  "pages/api/health/index.ts": `export default function health() { return "ok"; }`,
  "pages/api/version.ts": `const version = () => "1"; export default version;`,
  "app/@preview/catalog/route.ts": `const list = () => Response.json([]); export { list as GET };`,
  "app/catalog/[id]/route.ts": `export { update as PATCH } from '../../../handlers';`,
  "app/session/route.ts": `export { GET } from 'external-session';`,
  "app/_private/route.ts": `export function GET() {}`,
  "handlers.ts": `export function update() { return Response.json({}); }`,
  "client.ts": `axios.get('/ping').then(() => {});
cache.get('/src/main.ts');`,
  "app.py": `
from fastapi import FastAPI
app = FastAPI()

@app.api_route("/health", methods=["GET", "HEAD", "PATCH", "BREW", "GET"])
def health():
    return {"ok": True}

@app.api_route("/implicit")
def implicit():
    return {"ok": True}

@app.api_route("/explicit-none", methods=None)
def default_get():
    return {"ok": True}

@app.api_route("/dynamic", methods=METHODS)
def dynamic():
    return {"ok": True}
`,
};

const stage1 = await runStage1(files);
assert.equal(stage1.failures.length, 0, `parser failures: ${JSON.stringify(stage1.failures)}`);

const routes = stage1.parsed.flatMap(({ routes }) => routes);
assert.deepEqual(
  routes.filter(({ filePath }) => filePath.startsWith("app/"))
    .map(({ routePath, method }) => [routePath, method]),
  [["/api/users", "GET"], ["/", "POST"], ["/index", "GET"], ["/catalog", "GET"], ["/catalog/:id", "PATCH"], ["/session", "GET"]],
  "Next.js route groups do not contribute URL segments, including at the root",
);
assert.deepEqual(routes.filter(({ filePath }) => filePath.startsWith("pages/"))
  .map(({ routePath, method, handlerNames }) => [routePath, method, handlerNames]),
  [["/api/health", "UNSPECIFIED", ["health"]], ["/api/version", "UNSPECIFIED", ["version"]]]);
assert.equal(routes.filter(({ filePath }) => filePath === "client.ts").length, 0);
assert.deepEqual(
  routes.filter(({ filePath }) => filePath === "app.py")
    .map(({ routePath, method }) => [routePath, method]),
  [["/health", "GET"], ["/health", "HEAD"], ["/health", "PATCH"],
    ["/implicit", "GET"], ["/explicit-none", "GET"], ["/dynamic", "UNSPECIFIED"]],
  "FastAPI distinguishes explicit, default and dynamically supplied methods",
);

console.log("Route extraction checks passed.");
