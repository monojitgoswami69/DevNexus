import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { collectRepository } from "../src/repository";
import { buildStaticGraph } from "../src/static-graph";

const cases = [
  { fixture: "express", route: "GET /v1/orders", edge: "HANDLES" },
  { fixture: "nextjs", route: "DELETE /api/users/:id", edge: "HANDLES" },
  { fixture: "node", route: null, edge: "CALLS" },
  { fixture: "django", route: "UNSPECIFIED /users/", edge: "HANDLES" },
  { fixture: "flask", route: "DELETE /v1/users/:user_id", edge: "HANDLES" },
  { fixture: "fastapi", route: "POST /v1/users", edge: "HANDLES" },
];

for (const { fixture, route, edge } of cases) {
  test(`worker extracts ${fixture} symbols and ${edge} relationships`, async () => {
    const directory = fileURLToPath(new URL(`../../DevGraph_AI-backend/fixtures/${fixture}-app`, import.meta.url));
    const signal = new AbortController().signal;
    const source = await collectRepository(directory, signal);
    const graph = await buildStaticGraph(directory, source, directory, fixture, signal, () => {});
    const endpoint = graph.nodes.find(node => node.type === "APIEndpoint" && node.name === route);
    if (route) assert.ok(endpoint, `missing route ${route}`);
    assert.ok(graph.nodes.some(node => node.type === "Function" || node.type === "Class"));
    assert.ok(graph.edges.some(relation => relation.label === edge && (!endpoint || relation.source === endpoint.id)));
  });
}

test("worker preserves explicit Next.js method exports and resolves local and re-exported handlers", async () => {
  const directory = await mkdtemp(join(tmpdir(), "devatlas-next-routes-"));
  try {
    await mkdir(join(directory, "app", "catalog", "[id]"), { recursive: true });
    await mkdir(join(directory, "pages", "api"), { recursive: true });
    await mkdir(join(directory, "src"));
    await writeFile(join(directory, "tsconfig.json"), `{
      // Exact path alias and ordered fallback candidates from a root config
      "compilerOptions": { "baseUrl": "./src", "paths": { "@handlers": ["missing", "./handlers.js",], }, },
    }`);
    await writeFile(join(directory, "app", "catalog", "[id]", "route.ts"), `
import { load as view } from '@handlers';
export { view as GET };
export { update as PATCH } from '../../../src/handlers.js';
export { POST } from 'external-handlers';
`);
    await writeFile(join(directory, "src", "handlers.ts"), `
export function load() { return Response.json([]); }
export function update() { return Response.json({}); }
`);
    await writeFile(join(directory, "pages", "api", "health.ts"), `
const health = () => "ok";
export default health;
`);
    const signal = new AbortController().signal;
    const source = await collectRepository(directory, signal);
    const graph = await buildStaticGraph(directory, source, directory, "next-routes", signal, () => {});
    const handlers = new Map(graph.nodes.filter(node => node.type === "APIEndpoint").map(node => [
      node.name, node.direct_dependencies.filter(edge => edge.relationship === "HANDLES").map(edge => edge.name),
    ]));
    assert.deepEqual(handlers.get("GET /catalog/:id"), ["load"]);
    assert.deepEqual(handlers.get("PATCH /catalog/:id"), ["update"]);
    assert.deepEqual(handlers.get("POST /catalog/:id"), []);
    assert.deepEqual(handlers.get("UNSPECIFIED /api/health"), ["health"]);
    assert.equal(graph.reports.verification.issues.filter(issue => issue.code === "ORPHANED_ENDPOINT").length, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("worker resolves Django admin-style routes to their declared views", async () => {
  const directory = await mkdtemp(join(tmpdir(), "devgraph-django-routes-"));
  try {
    await mkdir(join(directory, "app"));
    await writeFile(join(directory, "app", "sites.py"), `
from functools import update_wrapper
from django import urls as routing
from django.urls import include, path as register, re_path
from . import views
from .views import account as account_view

def path(pattern, view):
    return view

def login(request):
    return None

class AdminSite:
    def get_urls(self):
        from django.urls import path

        def wrap(view):
            def wrapper(*args, **kwargs):
                return self.admin_view(view)(*args, **kwargs)
            return update_wrapper(wrapper, view)

        urlpatterns = [path("", wrap(self.index))]
        urlpatterns += [path("login/", self.login)]
        urlpatterns.append(re_path(r"^(?P<url>.*)$", wrap(self.catch_all_view)))
        return urlpatterns

    def index(self, request):
        return None

    def login(self, request):
        return None

    def catch_all_view(self, request):
        return None

class ModelAdmin:
    def get_urls(self):
        return [register("", self.index)]

    def index(self, request):
        return None

urlpatterns = [
    register("account/", account_view),
    routing.path("profile/", views.account),
    register(route="items/<int:item_id>/", view=views.Detail.as_view()),
    register("mounted/", include("app.more_urls")),
    register(prefix, views.account),
    path("unrelated/", views.account),
]
`);
    await writeFile(join(directory, "app", "views.py"), `
from .detail import Detail

def account(request):
    return None
`);
    await writeFile(join(directory, "app", "detail.py"), `
class Detail:
    def get(self, request):
        return None
`);
    const signal = new AbortController().signal;
    const source = await collectRepository(directory, signal);
    const graph = await buildStaticGraph(directory, source, directory, "django-routes", signal, () => {});
    assert.equal(graph.framework_by_file["app/sites.py"]?.framework, "django");
    const routes = graph.nodes.filter(node => node.type === "APIEndpoint");
    assert.equal(routes.length, 7);
    const targets = new Map(graph.nodes.map(node => [node.id, node]));
    const handles = (path: string) => routes.filter(route => route.path === path).flatMap(route => {
      assert.equal(route.method, "UNSPECIFIED");
      return graph.edges.filter(edge => edge.label === "HANDLES" && edge.source === route.id)
        .map(edge => targets.get(edge.target)!);
    });
    assert.equal(routes.filter(route => route.path === "/").length, 2);
    assert.equal(new Set(handles("/").map(node => node.id)).size, 2);
    assert.match(handles("/login/")[0]?.id ?? "", /^fn-adminsite-login-/);
    assert.equal(handles("^(?P<url>.*)$")[0]?.name, "catch_all_view");
    assert.equal(handles("/account/")[0]?.file_path, "app/views.py");
    assert.equal(handles("/profile/")[0]?.file_path, "app/views.py");
    const detailHandler = handles("/items/:item_id/")[0];
    assert.equal(detailHandler?.type, "Class");
    assert.equal(detailHandler?.file_path, "app/detail.py");
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("Django URL bindings preserve lexical scope and distinguish mounts from callable views", async t => {
  const directory = await mkdtemp(join(tmpdir(), "devgraph-django-bindings-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  await mkdir(join(directory, "app"));
  await writeFile(join(directory, "app", "views.py"), `\
from django.contrib.admin import AdminSite
from django.utils.decorators import decorator_from_middleware
from functools import partial as bind

def view(request):
    return None

class Detail:
    pass

class Callable:
    def __call__(self, request):
        return None
    def urls(self, request):
        return None
    @property
    def computed(self):
        return view

class Site(AdminSite):
    pass

site = Site()
callable_view = Callable()
class_view = Detail.as_view()
partial_view = bind(bind(view))
wrapped = decorator_from_middleware(Middleware)
`);
  await writeFile(join(directory, "app", "urls.py"), `\
from django.contrib import admin
from django.urls import include, path
from django.utils.translation import gettext_lazy as _
from . import views

def handler(request):
    return 'global'

def registered(flag):
    from django.urls import path as register
    from .views import view as local_view
    def handler(request):
        return 'local'
    return [register('local/', handler), path('local-import/', local_view)]

def shadowed(path):
    return path('phantom/', handler)

def conditionally_shadowed(flag):
    if flag:
        from unrelated import path
    return path('branch-phantom/', handler)

def unresolved(handler):
    return path('opaque-reference/', handler)

class Site(admin.AdminSite):
    def handler(self, request):
        return None
    def get_urls(self):
        return [path('admin-wrapper/', self.admin_view(self.handler))]
    def get_other_urls(self):
        self = external_instance()
        return [path('rebound-receiver/', self.handler)]

urlpatterns = [
    path('mounted/', admin.site.urls),
    path('custom-mount/', views.site.urls),
    path('included/', include('app.more')),
    path('class/', views.class_view),
    path('partial/', views.partial_view),
    path('callable/', views.callable_view),
    path('legitimate-urls-handler/', views.callable_view.urls),
    path('computed-property/', views.callable_view.computed),
    path(_('translated/' 'suffix/'), views.wrapped(views.view)),
    path('opaque-factory/', opaque_factory(handler)),
    path('duplicate/', handler, name='first'), path('duplicate/', handler, name='second'),
]
`);
  const signal = new AbortController().signal;
  const source = await collectRepository(directory, signal);
  const graph = await buildStaticGraph(directory, source, directory, "django-bindings", signal, () => {});
  const endpoints = graph.nodes.filter(node => node.type === "APIEndpoint");
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const handlers = (path: string) => endpoints.filter(node => node.path === path)
    .flatMap(node => node.direct_dependencies.filter(edge => edge.relationship === "HANDLES").map(edge => nodes.get(edge.id)));
  for (const path of ["/mounted/", "/custom-mount/", "/included/", "/phantom/", "/branch-phantom/"]) {
    assert.ok(!endpoints.some(node => node.path === path), `unexpected endpoint ${path}`);
  }
  assert.equal(handlers("/local/")[0]?.line_range?.start, 12);
  assert.equal(handlers("/local-import/")[0]?.file_path, "app/views.py");
  assert.equal(handlers("/class/")[0]?.name, "Detail");
  assert.equal(handlers("/class/")[0]?.type, "Class");
  assert.equal(handlers("/partial/")[0]?.name, "view");
  assert.equal(handlers("/callable/")[0]?.name, "__call__");
  assert.equal(handlers("/legitimate-urls-handler/")[0]?.name, "urls");
  assert.equal(handlers("/translated/suffix/")[0]?.name, "view");
  assert.equal(handlers("/admin-wrapper/")[0]?.line_range?.start, 28);
  assert.equal(new Set(endpoints.filter(node => node.path === "/duplicate/").map(node => node.id)).size, 2);
  for (const path of ["/opaque-factory/", "/opaque-reference/", "/computed-property/", "/rebound-receiver/"]) {
    assert.ok(endpoints.some(node => node.path === path), `missing endpoint ${path}`);
    assert.equal(handlers(path).length, 0, `unexpected handler for ${path}`);
  }
});
