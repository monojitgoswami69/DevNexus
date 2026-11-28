import assert from 'node:assert/strict';
import { collectLocalSources } from './collect-local.mts';
import { runStage1 } from '../src/lib/pipeline/stage1-ast';
import { runStage2 } from '../src/lib/pipeline/stage2-classify';
import { runStage3 } from '../src/lib/pipeline/stage3-verify';
import { assertSchemaConformance } from '../src/lib/pipeline/stage3-verify';

const fixtures = [
  'express-app',
  'nextjs-app',
  'fastapi-app',
  'flask-app',
  'django-app',
  'node-app',
  'complex-app',
  'route-identity',
  'jsx-calls',
];

for (const fixture of fixtures) {
  const files = collectLocalSources(`fixtures/${fixture}`);
  const stage1 = await runStage1(files);
  const stage2 = runStage2(stage1, {
    repoUrl: 'https://github.com/local/fixture-suite',
    repoName: fixture,
    packageJson: files['package.json'] ?? null,
    requirementsTxt: files['requirements.txt'] ?? null,
    pyprojectToml: files['pyproject.toml'] ?? null,
    allFiles: files,
    tree: Object.keys(files),
    commitHistory: [],
  });
  const stage3 = runStage3(stage2.nodes, files);
  const nodes = stage3.nodes.map(({ node }) => node);
  if (fixture === 'route-identity') {
    const routes = nodes.filter(n => n.type === 'APIEndpoint');
    assert.equal(new Set(routes.map(r => r.id)).size, 2, 'distinct literal paths need distinct endpoint identities');
    assert.deepEqual(routes.map(r => [r.path, r.direct_dependencies.filter(d => d.relationship === 'HANDLES').map(d => d.name)]),
      [['/foo-bar', ['flat']], ['/foo/bar', ['nested']]]);
  }
  const violations = assertSchemaConformance(nodes);
  if (fixture === 'jsx-calls') {
    const helper = nodes.find(n => n.name === 'formatName')!;
    for (const [type, name] of [['Component', 'Card'], ['Function', 'PlainView']]) {
      const caller = nodes.find(n => n.type === type && n.name === name)!;
      assert.ok(caller.direct_dependencies.some(d => d.relationship === 'CALLS' && d.id === helper.id), `${name} must call formatName`);
      assert.ok(helper.direct_dependents.some(d => d.relationship === 'CALLS' && d.id === caller.id));
    }
  }
  assert.equal(stage3.report.passed, true, `${fixture}: ${JSON.stringify(stage3.report.issues)}`);
  assert.equal(violations.length, 0, `${fixture}: ${violations.join('; ')}`);
  assert.equal(stage1.failures.length, 0, `${fixture}: parser failures`);
}

console.log(`Fixture suite passed: ${fixtures.length} parser/graph fixtures.`);

const pythonCalls = {
  'app/config.py': `
from .helpers import helper as imported_helper, Worker as ImportedWorker
from . import helpers as sibling
import app.helpers as absolute
import app.helpers
from external import remote
from .public import public_helper, PublicWorker, cycle, wildcard_helper

def helper():
    pass

def scan(paths, obj):
    list(set(paths))
    obj.helper()
    helper()
    imported_helper()
    sibling.sibling_helper()
    absolute.other()
    app.helpers.another()
    ImportedWorker.work()
    public_helper()
    PublicWorker.public_work()
    cycle()
    wildcard_helper()
    remote()

def shadowed(imported_helper):
    imported_helper()
    helper = imported_helper
    helper()

class Config:
    def load(self, obj):
        self.helper()
        Config.explicit_helper()
        obj.helper()

    def helper(self):
        pass

    @staticmethod
    def explicit_helper():
        pass
`,
  'app/helpers.py': `
def helper():
    pass

def other():
    pass

def sibling_helper():
    pass

def reexported_helper():
    pass

def wildcard_helper():
    pass

def another():
    pass

def remote():
    pass

class Worker:
    @staticmethod
    def work():
        pass

    @classmethod
    def public_work(cls):
        pass
`,
  'app/public/__init__.py': `
from ..helpers import *
from ..helpers import reexported_helper as public_helper, Worker as PublicWorker
from .circular import cycle
`,
  'app/public/circular.py': `
from . import cycle
`,
  'unrelated/fields.py': `
class Relation:
    def set(self, value):
        pass
`,
};
const pythonStage1 = await runStage1(pythonCalls);
const pythonStage2 = runStage2(pythonStage1, {
  repoUrl: 'https://github.com/local/fixture-suite',
  repoName: 'python-calls',
  packageJson: null,
  requirementsTxt: null,
  pyprojectToml: null,
  allFiles: pythonCalls,
  tree: Object.keys(pythonCalls),
  commitHistory: [],
});
const pythonNodes = pythonStage2.nodes.map(({ node }) => node);
const callIds = (name: string) => pythonNodes.find((node) => node.name === name)?.direct_dependencies
  .filter(({ relationship }) => relationship === 'CALLS').map(({ id }) => id).sort();
assert.deepEqual(callIds('scan'), pythonNodes.filter(({ name, id }) =>
  (name === 'helper' && !id.startsWith('fn-config-helper-'))
    || ['other', 'another', 'sibling_helper', 'work', 'reexported_helper', 'public_work'].includes(name),
).map(({ id }) => id).sort());
assert.deepEqual(callIds('load'), pythonNodes.filter(({ name, id }) =>
  (name === 'helper' && id.startsWith('fn-config-helper-')) || name === 'explicit_helper',
).map(({ id }) => id).sort());
assert.deepEqual(callIds('shadowed'), []);
