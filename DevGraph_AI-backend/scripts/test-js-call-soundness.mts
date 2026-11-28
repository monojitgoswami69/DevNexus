import assert from "node:assert/strict";
import { runStage1 } from "../src/lib/pipeline/stage1-ast";
import { runStage2 } from "../src/lib/pipeline/stage2-classify";

const files = {
  "src/library.ts": `
export function fetchUser() { return null; }
function privateUser() { return null; }
const exportedUser = () => null;
export { exportedUser as publicUser };
export const client = { fetchUser: () => 1 };
`,
  "src/default-named.ts": `export default function actualImpl() { return null; }`,
  "src/default-anonymous.ts": `export default function () { return null; }`,
  "src/remote.ts": `export function remoteOnly() { return null; }`,
  "src/calls.ts": `
import { fetchUser as loadUser } from "./library";
import * as users from "./library";
import { client as namedClient, type fetchUser as typeOnly } from "./library";

export function localHelper() { return 1; }
export function callbackTarget() { return 2; }

export function aliasedCaller() { return loadUser(); }
export function shadowedAliasCaller(loadUser: () => null) { return loadUser(); }
export function namespaceCaller() { return users.fetchUser(); }
export function shadowedNamespaceCaller(users: { fetchUser(): null }) { return users.fetchUser(); }
export function shadowedSingleParam() {
  const deferredSingle = users => users.fetchUser();
  return deferredSingle;
}
export function nestedParameterCaller({ users }: { users: { fetchUser(): null } }) {
  const deferredParam = () => users.fetchUser();
  return deferredParam;
}
export function destructuredKeyCaller({ users: other }: { users: number }) { return users.fetchUser(); }
export function restParamCaller(...users: unknown[]) { return users.fetchUser(); }
export function shadowedLocalCaller(task: () => null) { const loadUser = task; return loadUser(); }
export function shadowedVarCaller(task: () => null) { if (task) { var loadUser = task; } return loadUser(); }
export function shadowedLoopCaller(tasks: unknown[]) { for (const users of tasks) users.fetchUser(); }
export function blockLocalCaller(task: () => null) {
  if (task) { const { fetch: loadUser } = task; loadUser(); }
  return loadUser();
}
export function blockDeclarationCaller() {
  {
    function loadUser() { return 7; }
    loadUser();
  }
  return loadUser();
}
export function siblingBlockCaller() {
  { function loadUser() {} }
  { return loadUser(); }
}
export function catchCaller() {
  try { throw 0; } catch (users) { users.fetchUser(); }
}
export function visibleAfterCatchCaller() {
  try { throw 0; } catch (users) { users.fetchUser(); }
  return users.fetchUser();
}
export function chainedNamespaceCaller() { return users.client.fetchUser(); }
export function namedMemberCaller() { return namedClient.fetchUser(); }
export function privateNamespaceCaller() { return users.privateUser(); }
export function exportedAliasCaller() { return users.publicUser(); }
export function typeOnlyCaller() { return typeOnly(); }
export function shadowedByNestedDeclaration() {
  function loadUser() { return null; }
  return loadUser();
}
export function unimportedCrossFileCaller() { return remoteOnly(); }
export function directCaller() { return localHelper(); }
export function memberCaller(client: { localHelper(): number }) { return client.localHelper(); }
export function callbackCaller() {
  const deferred = () => callbackTarget();
  return deferred;
}
export function nestedScope() {
  function nestedOnly() { return 3; }
  return nestedOnly();
}
export function unrelatedNestedCaller() { return nestedOnly(); }
export class Store {
  save() { return 4; }
  static save() { return 5; }
  callSave() { return this.save(); }
  static callStaticSave() { return this.save(); }
  callNestedOrdinary() {
    const ordinaryThis = function () { return this.save(); };
    return ordinaryThis;
  }
  callNestedArrow() {
    const arrowThis = () => this.save();
    return arrowThis;
  }
  callNestedProperty() { return this.other.save(); }
}
export function topLevelSave() { return save(); }
export function save() { return 5; }
`,
  "src/default-callers.ts": `
import runNamed from "./default-named";
import runAnonymous from "./default-anonymous";
export function namedDefaultCaller() { return runNamed(); }
export function anonymousDefaultCaller() { return runAnonymous(); }
`,
  "src/commonjs.js": `
function primary() {}
function second() {}
module.exports = { fetch: primary, second };
`,
  "src/commonjs-other.js": `
exports.fetch = function wrongModule() {};
`,
  "src/commonjs-callers.js": `
const shared = require("./commonjs");
const { fetch: renamed } = require("./commonjs");
const requiredMember = require("./commonjs").fetch;

function requireCaller() { shared.fetch(); renamed(); requiredMember(); }
function scopedRequireCaller() {
  const shared = require("./commonjs-other");
  return shared.fetch();
}
function unrelatedRequireCaller() { return shared.fetch(); }
function hiddenRequireCaller(require) { const fake = require("./commonjs"); return fake.fetch(); }
function assignmentCaller(other) { let users = require("./commonjs"); users = other; return users.fetch(); }
function assignmentAfterCallCaller(other) { let users = require("./commonjs"); users.fetch(); users = other; }
function namedAssignmentCaller(other) { let { fetch } = require("./commonjs"); fetch = other; return fetch(); }
function propertyAssignmentCaller(other) { const users = require("./commonjs"); users.fetch = other; return users.fetch(); }
function safeMemberCaller(other) { const users = require("./commonjs"); users.second = other; return users.fetch(); }
function dynamicPropertyAssignmentCaller(other, key) { const users = require("./commonjs"); users[key] = other; return users.fetch(); }
function assignmentInShadow(other) { if (other) { let shared = other; shared = {}; } return shared.fetch(); }
`,
};

const stage1 = await runStage1(files);
assert.equal(stage1.failures.length, 0, `parser failures: ${JSON.stringify(stage1.failures)}`);
const stage2 = runStage2(stage1, {
  repoUrl: "https://github.com/local/js-call-soundness",
  repoName: "js-call-soundness",
  packageJson: null,
  requirementsTxt: null,
  pyprojectToml: null,
  allFiles: files,
  tree: Object.keys(files),
  commitHistory: [],
});
const functions = stage2.nodes.filter(({ node }) => node.type === "Function").map(({ node }) => node);
const fn = (name: string, path?: string) => {
  const found = functions.find((node) => node.name === name && (!path || node.file_path === path));
  assert.ok(found, `missing function ${name} in ${path ?? "any file"}`);
  return found;
};
const calls = (name: string, path?: string) => fn(name, path).direct_dependencies
  .filter((edge) => edge.relationship === "CALLS").map((edge) => edge.id);

const importedTarget = fn("fetchUser", "src/library.ts");
assert.ok(calls("aliasedCaller", "src/calls.ts").includes(importedTarget.id), "aliased named imports resolve to the exported function");
const namedDefaultTarget = fn("actualImpl", "src/default-named.ts");
assert.ok(calls("namedDefaultCaller", "src/default-callers.ts").includes(namedDefaultTarget.id), "aliased default imports resolve to a named default-exported function");
const anonymousDefaultTarget = fn("default", "src/default-anonymous.ts");
assert.ok(calls("anonymousDefaultCaller", "src/default-callers.ts").includes(anonymousDefaultTarget.id), "aliased default imports resolve to an anonymous default-exported function");
assert.ok(!calls("shadowedAliasCaller", "src/calls.ts").includes(importedTarget.id), "parameters shadow same-named imports");
const nestedParent = fn("shadowedByNestedDeclaration", "src/calls.ts");
const nestedLoadUser = functions.find((node) => node.file_path === nestedParent.file_path && node.name === "loadUser"
  && node.line_range && nestedParent.line_range
  && node.line_range.start > nestedParent.line_range.start && node.line_range.end < nestedParent.line_range.end)!;
assert.ok(calls("shadowedByNestedDeclaration", "src/calls.ts").includes(nestedLoadUser.id), "visible nested declarations shadow same-named imports");
assert.ok(!calls("shadowedByNestedDeclaration", "src/calls.ts").includes(importedTarget.id), "nested declaration calls do not resolve to the imported target");
assert.deepEqual(calls("unimportedCrossFileCaller", "src/calls.ts"), [], "unimported cross-file names are not guessed globally");
for (const caller of [
  "shadowedNamespaceCaller", "deferredSingle", "deferredParam", "restParamCaller", "shadowedLocalCaller", "shadowedVarCaller",
  "shadowedLoopCaller", "catchCaller", "chainedNamespaceCaller", "namedMemberCaller", "privateNamespaceCaller", "typeOnlyCaller",
]) {
  assert.deepEqual(calls(caller, "src/calls.ts"), [], `${caller} has no statically bound call`);
}
for (const caller of ["namespaceCaller", "destructuredKeyCaller", "blockLocalCaller", "siblingBlockCaller", "visibleAfterCatchCaller"]) {
  assert.deepEqual(calls(caller, "src/calls.ts"), [importedTarget.id], `${caller} keeps the import call in its visible scope`);
}
const blockTargets = calls("blockDeclarationCaller", "src/calls.ts");
assert.equal(blockTargets.length, 2, "one caller can invoke both the block declaration and the imported alias");
assert.ok(blockTargets.includes(importedTarget.id));
assert.ok(blockTargets.some((id) => functions.some((node) => node.id === id && node.name === "loadUser")));
assert.deepEqual(calls("exportedAliasCaller", "src/calls.ts"), [fn("exportedUser", "src/library.ts").id]);

const localTarget = fn("localHelper", "src/calls.ts");
assert.ok(calls("directCaller", "src/calls.ts").includes(localTarget.id), "same-file direct calls still resolve");
assert.ok(!calls("memberCaller", "src/calls.ts").includes(localTarget.id), "unbound member calls do not resolve to same-named local functions");
assert.ok(calls("nestedScope", "src/calls.ts").some((id) => functions.some((node) => node.id === id && node.name === "nestedOnly")), `a nested declaration resolves within its lexical parent; raw=${JSON.stringify(stage1.parsed.flatMap((parsed) => parsed.functions.filter((item) => ["nestedScope", "nestedOnly"].includes(item.name)).map(({ name, callees, jsScope }) => ({ name, callees, jsScope }))))}; edges=${JSON.stringify(calls("nestedScope", "src/calls.ts"))}`);
assert.deepEqual(calls("unrelatedNestedCaller", "src/calls.ts"), [], "nested declarations do not leak into unrelated scopes");

const storeClass = stage2.nodes.find(({ node }) => node.type === "Class" && node.name === "Store")!.node;
const storeSaveId = storeClass.direct_dependencies.find((edge) => edge.relationship === "HAS_METHOD" && edge.name === "save")!.id;
assert.ok(calls("callSave", "src/calls.ts").includes(storeSaveId), "this.method resolves to the actual method on the enclosing class");
assert.deepEqual(calls("arrowThis", "src/calls.ts"), [storeSaveId], "arrows inherit the enclosing method's this");
assert.deepEqual(calls("ordinaryThis", "src/calls.ts"), [], "ordinary nested functions have a separate this");
assert.deepEqual(calls("callNestedProperty", "src/calls.ts"), [], "this.other.method does not resolve to this.method");
const storeStaticId = storeClass.direct_dependencies.find((edge) => edge.relationship === "HAS_METHOD" && edge.name === "save" && edge.id !== storeSaveId)!.id;
assert.deepEqual(calls("callStaticSave", "src/calls.ts"), [storeStaticId], "static and instance methods use separate receivers");
assert.ok(!calls("topLevelSave", "src/calls.ts").includes(storeSaveId), "a top-level call does not bind to a class method");

const callbackTarget = fn("callbackTarget", "src/calls.ts");
fn("deferred", "src/calls.ts");
assert.ok(!calls("callbackCaller", "src/calls.ts").includes(callbackTarget.id), "outer functions exclude calls nested in callbacks");
assert.ok(calls("deferred", "src/calls.ts").includes(callbackTarget.id), "callback function retains its own call edge");

const commonJsPath = "src/commonjs-callers.js";
const primary = fn("primary", "src/commonjs.js").id;
for (const caller of ["requireCaller", "unrelatedRequireCaller", "assignmentAfterCallCaller", "safeMemberCaller", "assignmentInShadow"]) {
  assert.deepEqual(calls(caller, commonJsPath), [primary], `${caller} resolves the original require binding`);
}
assert.deepEqual(calls("scopedRequireCaller", commonJsPath), [fn("wrongModule", "src/commonjs-other.js").id]);
for (const caller of ["hiddenRequireCaller", "assignmentCaller", "namedAssignmentCaller", "propertyAssignmentCaller", "dynamicPropertyAssignmentCaller"]) {
  assert.deepEqual(calls(caller, commonJsPath), [], `${caller} does not call the original module export`);
}

const jsxText = await runStage1({
  "room.tsx": "export function Room() { return <button>Join & Host Room</button>; }",
  "broken.tsx": "export function Broken() { return <button>{</button>; }",
});
assert.deepEqual(jsxText.parsed.find(({ file }) => file.path === "room.tsx")?.parseErrors, []);
assert.ok(jsxText.parsed.find(({ file }) => file.path === "broken.tsx")?.parseErrors.length);

console.log("JS call soundness and JSX parser checks passed.");
