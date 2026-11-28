import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compactGraph } from "../../shared/compact-graph";
import { collectRepository } from "../src/repository";
import { buildStaticGraph } from "../src/static-graph";

test("indexes source, symbols, routes and relationship targets beyond the previous caps", async t => {
  const directory = await mkdtemp(join(tmpdir(), "devatlas-scale-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = Array.from({ length: 510 }, (_, i) => i);
  for (const i of files) {
    await writeFile(join(directory, `lib${i.toString().padStart(3, "0")}.py`), [
      `def leaf_${i}(): return ${i}`,
      `def bridge_${i}(): return leaf_${i}()`,
      `def root_${i}(): return bridge_${i}()`,
      "",
    ].join("\n"));
  }
  await writeFile(join(directory, "z_routes.py"), [
    "from fastapi import FastAPI",
    "from lib509 import root_509",
    "app = FastAPI()",
    "@app.get('/late-route')",
    "def late_handler(): return root_509()",
    "@app.head('/late-route')",
    "def late_head(): return root_509()",
    "",
  ].join("\n"));
  const signal = new AbortController().signal;
  const source = await collectRepository(directory, signal);
  assert.equal(source.loadedSource, 511);
  assert.equal(source.skippedSource, 0);
  const graph = await buildStaticGraph(directory, source, "fixture", "scale-fixture", signal, () => {});
  assert.ok(graph.nodes.length > 2000);
  assert.equal(graph.nodes.filter(node => node.type === "Module").length, 511);
  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  assert.equal(byId.size, graph.nodes.length);
  for (const edge of graph.edges) {
    assert.ok(byId.get(edge.source)?.direct_dependencies.some(dep => dep.id === edge.target && dep.relationship === edge.label));
    assert.ok(byId.get(edge.target)?.direct_dependents.some(dep => dep.id === edge.source && dep.relationship === edge.label));
  }
  const edgeExists = (label: string, from: string, to: string) => graph.edges.some(edge =>
    edge.label === label && byId.get(edge.source)?.name === from && byId.get(edge.target)?.name === to);
  assert.ok(edgeExists("HANDLES", "GET /late-route", "late_handler"));
  assert.ok(edgeExists("HANDLES", "HEAD /late-route", "late_head"));
  assert.ok(edgeExists("CALLS", "late_handler", "root_509"));
  assert.ok(edgeExists("CALLS", "bridge_509", "leaf_509"));
  assert.ok(edgeExists("IMPORTS", "z_routes.py", "lib509.py"));
  assert.ok(!graph.nodes.some(node => node.type === "ExternalPackage" && node.package_name === "lib509"));
  const compact = compactGraph(graph);
  assert.ok(compact.nodes.every(node => !("direct_dependencies" in node || "direct_dependents" in node)));
  assert.deepEqual(compact.edges, graph.edges);
});

test("Django model Meta options distinguish abstract, proxy and explicit tables", async t => {
  const directory = await mkdtemp(join(tmpdir(), "devatlas-models-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, "models.py"), [
    "from django.db import models",
    "class Parent(models.Model):",
    "    name = models.CharField(max_length=120)",
    "    class Meta:",
    "        abstract = True",
    "class Widget(models.Model):",
    "    name = models.CharField(max_length=120)",
    "    class Meta:",
    "        db_table = 'stored_widgets'",
    "class WidgetProxy(models.Model):",
    "    name = models.CharField(max_length=120)",
    "    class Meta:",
    "        proxy = True",
    "from django.urls import path",
    "from .registry import unknown_handler",
    "urlpatterns = [path('runtime/', unknown_handler)]",
    "",
  ].join("\n"));
  const signal = new AbortController().signal;
  const source = await collectRepository(directory, signal);
  const graph = await buildStaticGraph(directory, source, "fixture", "model-fixture", signal, () => {});
  assert.deepEqual(graph.nodes.filter(node => node.type === "DBTable").map(node => node.name), ["stored_widgets"]);
  const metaClasses = graph.nodes.filter(node => node.type === "Class" && node.name === "Meta");
  assert.equal(metaClasses.length, 3);
  assert.equal(new Set(metaClasses.map(node => node.id)).size, 3);
  const unresolved = graph.nodes.find(node => node.type === "APIEndpoint" && node.path === "/runtime/");
  assert.ok(unresolved);
  assert.ok(!unresolved.direct_dependencies.some(edge => edge.relationship === "HANDLES"));
  assert.ok(graph.truncations.some(notice => notice.what === "unresolved route handlers"));
});
