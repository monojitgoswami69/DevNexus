import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runStage1 } from "../src/lib/pipeline/stage1-ast";

const files = {
  "default-import.ts": `
import express from "express";
const app = express();
function listUsers() { return []; }
app.get("/users", listUsers);
app.route("/orders").get(listUsers).post((req, res) => res.sendStatus(201));
`,
  "namespace-import.ts": `
import * as express from "express";
const router = express.Router();
router.put("/users/:id", updateUser);
`,
  "named-router.ts": `
import { Router as createRouter } from "express";
const router = createRouter();
router.delete("/users/:id", removeUser);
`,
  "commonjs.ts": `
const express = require("express");
const app = express();
const { Router: makeRouter } = require("express");
const router = makeRouter();
const direct = require("express")();
app.patch("/items/:id", updateItem);
router.get("/items", listItems);
direct.post("/items", createItem);
`,
  "unrelated.ts": `
const cache = { get(path, options) {} };
cache.get("/not-a-route", { fresh: true });
const client = { post(path, body) {} };
client.post("/also-not-a-route", { ok: true });
request(app).get("/test-only");
`,
};

const stage1 = await runStage1(files);
assert.equal(stage1.failures.length, 0, `parser failures: ${JSON.stringify(stage1.failures)}`);
const routes = stage1.parsed.flatMap(({ routes }) => routes);
assert.deepEqual(
  routes.map(({ filePath, receiver, routePath, method, handlerNames }) => [filePath, receiver, routePath, method, handlerNames]),
  [
    ["default-import.ts", "app", "/users", "GET", ["listUsers"]],
    ["default-import.ts", "app", "/orders", "POST", []],
    ["default-import.ts", "app", "/orders", "GET", ["listUsers"]],
    ["namespace-import.ts", "router", "/users/:id", "PUT", ["updateUser"]],
    ["named-router.ts", "router", "/users/:id", "DELETE", ["removeUser"]],
    ["commonjs.ts", "app", "/items/:id", "PATCH", ["updateItem"]],
    ["commonjs.ts", "router", "/items", "GET", ["listItems"]],
    ["commonjs.ts", "direct", "/items", "POST", ["createItem"]],
  ],
  "only verified Express app/router receivers emit routes, including route() method chains",
);

const fixture = await runStage1({
  "fixtures/express-app/server.js": await readFile(new URL("../fixtures/express-app/server.js", import.meta.url), "utf8"),
});
assert.deepEqual(
  fixture.parsed.flatMap(({ routes }) => routes.map(({ routePath, method }) => [routePath, method])),
  [["/v1/orders", "GET"], ["/v1/orders", "POST"], ["/v1/orders/:id", "DELETE"]],
  "the checked-in Express fixture keeps all three endpoint registrations",
);

console.log("Express route extraction checks passed.");
