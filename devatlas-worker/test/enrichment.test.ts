import assert from "node:assert/strict";
import test from "node:test";
import { enrichGraph } from "../src/enrichment";

function node(id: string, start = 1, end = start) {
  return {
    id, name: id, type: "Function", file_path: "example.ts", line_range: { start, end },
    ai_analysis: "", metadata: { preserved: true } as Record<string, unknown>,
  };
}

const answer = (summary: string) => ({ summary, findings: [], dependencies: [] });

test("analyzes dependencies first and stores measured source evidence", async () => {
  const caller = node("caller", 2);
  const callee = node("callee");
  const packageNode = { ...node("external"), file_path: null };
  const graph = {
    nodes: [caller, callee, packageNode],
    edges: [{ source: "caller", target: "callee", label: "CALLS", provenance: "resolved" }],
  };
  const visited: string[] = [];
  const progress: number[] = [];
  const coverage = await enrichGraph(graph, {
    files: new Map([["example.ts", "const callee = (n) => n + 1;\nconst caller = () => callee(3);"]]),
    onProgress: (done) => progress.push(done),
    provider: async (prompt) => {
      const input = JSON.parse(prompt);
      visited.push(input.node.name);
      if (input.node.name !== "caller") return answer("Increments its argument.");
      assert.equal(input.dependencies[0].summary, "Increments its argument.");
      assert.deepEqual(input.source.lines, [{ line: 2, text: "const caller = () => callee(3);" }]);
      return {
        summary: "Increments a constant through a helper.",
        findings: [{ finding: "The input is fixed.", quote: "callee(3)" }],
        dependencies: [{ reference: 0, usage: "Passes 3 and returns the incremented result.", quote: "callee(3)" }],
      };
    },
  });
  assert.deepEqual(visited, ["callee", "caller", "external"]);
  assert.deepEqual(progress, [1, 2, 3]);
  assert.deepEqual(coverage, { total: 3, analyzed: 3, failed: 0 });
  const evidence = { line: 2, path: "example.ts", quote: "callee(3)" };
  assert.deepEqual(caller.metadata.ai_analysis, {
    summary: "Increments a constant through a helper.",
    findings: [{ finding: "The input is fixed.", evidence }],
    dependencies: [{ id: "callee", relationship: "CALLS", usage: "Passes 3 and returns the incremented result.", evidence }],
  });
  assert.equal(caller.metadata.preserved, true);
  assert.match(caller.ai_analysis, /example\.ts:2/);
  assert.equal(graph.edges.length, 1);
});

test("missing Sarvam configuration leaves AI analysis unpopulated", async () => {
  const target = node("target");
  const coverage = await enrichGraph({ nodes: [target], edges: [] }, { files: {}, sarvamApiKey: "" });
  assert.deepEqual(coverage, { total: 1, analyzed: 0, failed: 1, reason: "Sarvam API key is missing" });
  assert.equal(target.ai_analysis, "");
  assert.deepEqual(target.metadata, { preserved: true });
});

test("retries transient errors and rejects fabricated evidence without losing coverage for other nodes", async () => {
  const bad = node("bad");
  const good = node("good");
  const attempts = new Map<string, number>();
  const coverage = await enrichGraph({ nodes: [bad, good], edges: [] }, {
    files: { "example.ts": "const value = 1;" },
    provider: async (prompt) => {
      const { name } = JSON.parse(prompt).node;
      const count = (attempts.get(name) ?? 0) + 1;
      attempts.set(name, count);
      if (name === "bad") {
        return { ...answer("A fabricated finding."), findings: [{ finding: "Invented", quote: "absent source" }] };
      }
      if (count === 1) throw new Error("temporary provider outage");
      return answer("Declares value.");
    },
  });
  assert.deepEqual([...attempts], [["bad", 3], ["good", 2]]);
  assert.equal(coverage.analyzed, 1);
  assert.equal(coverage.failed, 1);
  assert.match(coverage.reason ?? "", /cited source/);
  assert.equal(bad.metadata.ai_analysis, undefined);
  assert.equal(good.ai_analysis, "Declares value.");
});

test("handles cycles, bounds source and gives dependents the available summaries", async () => {
  const caller = node("caller", 1, 100);
  const a = node("a", 1, 100);
  const b = node("b", 1, 100);
  const observations: [string, boolean][] = [];
  const coverage = await enrichGraph({
    nodes: [caller, a, b],
    edges: [
      { source: "caller", target: "a" },
      { source: "a", target: "b" },
      { source: "b", target: "a" },
    ],
  }, {
    files: { "example.ts": Array.from({ length: 100 }, () => "a".repeat(1000)).join("\n") },
    provider: async (prompt) => {
      const input = JSON.parse(prompt);
      assert.equal(input.source.truncated, true);
      assert.ok(prompt.length < 15_000);
      observations.push([input.node.name, Boolean(input.dependencies[0].summary)]);
      return answer(input.node.name);
    },
  });
  assert.deepEqual(coverage, { total: 3, analyzed: 3, failed: 0 });
  assert.deepEqual(observations, [["b", false], ["a", true], ["caller", true]]);
});

test("Sarvam transport requests structured DeepSeek output and stops after a rejected key", async (context) => {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  context.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    requests.push({ url, init });
    if (requests.length === 1) {
      return Response.json({
        choices: [{
          finish_reason: "stop",
          message: { content: JSON.stringify(answer("Returns the computed value.")) },
        }],
      });
    }
    return Response.json({ error: { message: "Invalid API key" } }, { status: 403 });
  });
  const nodes = [node("first"), node("second"), node("third")];
  const coverage = await enrichGraph({ nodes, edges: [] }, {
    files: { "example.ts": "return value + 1;" },
    sarvamModel: "deepseekv4.1-flash-1017",
    sarvamApiKey: "test-only-key",
    maxRequests: 3,
  });
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.url, "https://api.sarvam.ai/v2/chat/completions");
  const init = requests[0]?.init;
  assert.equal(new Headers(init?.headers).get("api-subscription-key"), "test-only-key");
  const body = JSON.parse(String(init?.body));
  assert.equal(body.model, "deepseekv4.1-flash-1017");
  assert.equal(body.reasoning_effort, "none");
  assert.equal(body.max_tokens, 2500);
  assert.equal(body.stream, false);
  assert.equal(body.response_format.type, "json_schema");
  assert.deepEqual(body.response_format.json_schema.schema.required, ["summary", "findings", "dependencies"]);
  assert.deepEqual(body.messages.map(({ role }: { role: string }) => role), ["system", "user"]);
  assert.deepEqual(coverage, {
    total: 3, analyzed: 1, failed: 2, reason: "Sarvam rejected the API key (1)",
  });
  assert.equal(nodes[0]?.ai_analysis, "Returns the computed value.");
  assert.equal(nodes[2]?.ai_analysis, "");
});

test("the enrichment request limit counts retries and preserves validated partial coverage", async () => {
  const targets = [node("good"), node("transient"), node("skipped")];
  const sent: string[] = [];
  const coverage = await enrichGraph({ nodes: targets, edges: [] }, {
    files: {},
    maxRequests: 2,
    provider: async (prompt) => {
      const { name } = JSON.parse(prompt).node;
      sent.push(name);
      if (name === "transient") throw new Error("retryable");
      return answer("Validated.");
    },
  });
  assert.deepEqual(sent, ["good", "transient"]);
  assert.deepEqual(coverage, {
    total: 3, analyzed: 1, failed: 2,
    reason: "Sarvam request or response failed (1); Sarvam enrichment request limit reached after 2 API attempts",
  });
  assert.equal(targets[0]?.ai_analysis, "Validated.");
  assert.equal(targets[2]?.ai_analysis, "");
});

test("concurrent enrichments share the Sarvam rate limit and a waiting job can cancel", async (context) => {
  const sent: number[] = [];
  let firstRequest!: () => void;
  const firstStarted = new Promise<void>((resolve) => { firstRequest = resolve; });
  context.mock.method(globalThis, "fetch", async () => {
    sent.push(performance.now());
    if (sent.length === 1) {
      firstRequest();
      return Response.json({ error: { message: "Too many requests" } }, { status: 429, headers: { "Retry-After": "2" } });
    }
    return Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer("Validated.")) } }],
    });
  });

  const options = { files: {}, sarvamApiKey: "test-only-key", sarvamModel: "deepseekv4.1-flash-1017", maxRequests: 2 };
  const first = enrichGraph({ nodes: [node("first")], edges: [] }, options);
  await firstStarted;
  const second = enrichGraph({ nodes: [node("second")], edges: [] }, options);
  const controller = new AbortController();
  const cancelled = enrichGraph({ nodes: [node("cancelled")], edges: [] }, { ...options, signal: controller.signal });
  controller.abort();
  await assert.rejects(cancelled, { name: "AbortError" });

  const results = await Promise.all([first, second]);
  assert.deepEqual(results, Array(2).fill({ total: 1, analyzed: 1, failed: 0 }));
  assert.equal(sent.length, 3);
  assert.ok(sent[1]! - sent[0]! >= 1900, "both jobs honor the retry delay");
  assert.ok(sent[2]! - sent[1]! >= 1450, "simultaneous jobs share one request slot");
});

test("caps formatted ai_analysis at 20,000 characters", async () => {
  const longPath = `${"pkg/".repeat(220)}example.ts`;
  const deps = Array.from({ length: 12 }, (_, i) => node(`dep-${i}-${"d".repeat(120)}`));
  const denseTarget = { ...node("dense"), file_path: longPath };
  const edges = deps.map((dep) => ({ source: denseTarget.id, target: dep.id, label: "CALLS" }));
  const coverage = await enrichGraph({ nodes: [...deps, denseTarget], edges }, {
    files: { [longPath]: "return 1;", "example.ts": "return 1;" },
    provider: async (prompt) => {
      const input = JSON.parse(prompt) as { dependencies?: unknown[] };
      return {
        summary: "A".repeat(1800),
        findings: Array.from({ length: 5 }, () => ({ finding: "x".repeat(750), quote: "return 1;" })),
        dependencies: Array.from({ length: input.dependencies?.length ?? 0 }, (_, reference) => ({
          reference,
          usage: "u".repeat(750),
          quote: "return 1;",
        })),
      };
    },
  });
  assert.equal(coverage.analyzed, 13);
  assert.equal(denseTarget.ai_analysis.length, 20_000);
});

test("selects model-appropriate reasoning_effort for non-DeepSeek Sarvam models", async (context) => {
  const bodies: Record<string, unknown>[] = [];
  context.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({
      choices: [{
        finish_reason: "stop",
        message: { content: JSON.stringify(answer("Validated.")) },
      }],
    });
  });

  const kimiCoverage = await enrichGraph({ nodes: [node("kimiTarget")], edges: [] }, {
    files: { "example.ts": "return 1;" },
    sarvamApiKey: "test-only-key",
    sarvamModel: "kimi-k3.1-pro",
    maxRequests: 2,
  });
  assert.equal(kimiCoverage.analyzed, 1);
  assert.equal(bodies[0]?.reasoning_effort, "low");

  const gemmaCoverage = await enrichGraph({ nodes: [node("gemmaTarget")], edges: [] }, {
    files: { "example.ts": "return 1;" },
    sarvamApiKey: "test-only-key",
    sarvamModel: "gemma4",
    maxRequests: 2,
  });
  assert.equal(gemmaCoverage.analyzed, 1);
  assert.equal("reasoning_effort" in (bodies[1] ?? {}), false);
});

test("clamps past HTTP-date Retry-After headers instead of waiting negatively or indefinitely", async (context) => {
  let calls = 0;
  context.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    if (calls === 1) {
      return Response.json(
        { error: { message: "Too many requests" } },
        { status: 429, headers: { "Retry-After": "Wed, 21 Oct 2015 07:28:00 GMT" } },
      );
    }
    return Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer("Recovered.")) } }],
    });
  });

  const target = node("pastRetry");
  const started = performance.now();
  const coverage = await enrichGraph({ nodes: [target], edges: [] }, {
    files: {},
    sarvamApiKey: "test-only-key",
    sarvamModel: "deepseekv4.1-flash-1017",
    maxRequests: 2,
  });
  assert.equal(coverage.analyzed, 1);
  assert.equal(target.ai_analysis, "Recovered.");
  assert.ok(performance.now() - started < 5000);
});

test("skipEnriched reuses existing node summaries and triggers checkpoints for new nodes", async () => {
  const callee = {
    ...node("callee"),
    ai_analysis: "Previously computed summary.",
    metadata: { preserved: true, ai_analysis: { summary: "Previously computed summary.", findings: [], dependencies: [] } },
  };
  const caller = node("caller", 2);
  const visited: string[] = [];
  let checkpoints = 0;
  const coverage = await enrichGraph(
    { nodes: [caller, callee], edges: [{ source: "caller", target: "callee", label: "CALLS" }] },
    {
      files: { "example.ts": "const callee = () => 1;\nconst caller = () => callee();" },
      skipEnriched: true,
      onCheckpoint: () => { checkpoints += 1; },
      provider: async (prompt) => {
        const input = JSON.parse(prompt);
        visited.push(input.node.name);
        assert.equal(input.dependencies[0]?.summary, "Previously computed summary.");
        return answer("Calls pre-enriched callee.");
      },
    },
  );
  assert.deepEqual(visited, ["caller"]);
  assert.equal(checkpoints, 1);
  assert.deepEqual(coverage, { total: 2, analyzed: 2, failed: 0 });
  assert.equal(caller.ai_analysis, "Calls pre-enriched callee.");
});
