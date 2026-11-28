import type { Node as TSNode } from "web-tree-sitter";
import type { FileParseResult, SourceFile } from "@/lib/pipeline/types";
import { literalText, spanOf, walk } from "@/lib/pipeline/ast-engine";

/** Scheduler/queue entrypoints we recognise on the JS side. */
const CRON_RECEIVERS = new Set(["cron", "croner", "nodeCron", "schedule"]);

const QUEUE_CTORS = new Set(["Worker", "Queue", "CronJob", "BullMQ"]);

// ─── Jobs (cron / queue entrypoints) ──────────────────────────────────────────

function secondIdentifier(args: TSNode | null): string | null {
  const second = args?.namedChild(1);
  if (!second) return null;
  if (second.type === "identifier" || second.type === "member_expression") return second.text;
  // arrow/handler bodies — find the handler name inside factory wrappers
  const inner = second.namedChild(0);
  if (inner && (inner.type === "identifier" || inner.type === "member_expression")) return inner.text;
  return null;
}

export function collectJobs(root: TSNode, file: SourceFile, out: FileParseResult): void {
  walk(root, (n) => {
    // cron.schedule("...", handler) / croner-style receivers
    if (n.type === "call_expression") {
      const callee = n.childForFieldName("function");
      if (callee?.type === "member_expression") {
        const prop = callee.childForFieldName("property")?.text;
        const obj = callee.childForFieldName("object")?.text;
        const args = n.childForFieldName("arguments");
        if ((prop === "schedule" && obj && CRON_RECEIVERS.has(obj)) || (prop === "addJob" && obj && /agenda/i.test(obj ?? ""))) {
          const first = args?.namedChild(0);
          const schedule = literalText(first);
          out.jobs.push({
            name: `cron ${schedule ?? ""}`.trim() || "cron job",
            kind: "cron",
            schedule: schedule ?? null,
            span: spanOf(n),
            filePath: file.path,
            handlerName: secondIdentifier(args),
          });
        }
      }
      return;
    }

    // new Worker("queue", processor) — bullmq / Agenda-style consumers
    if (n.type === "new_expression") {
      const ctor = n.childForFieldName("constructor")?.text ?? "";
      if (!QUEUE_CTORS.has(ctor)) return;
      const args = n.childForFieldName("arguments");
      const first = args?.namedChild(0);
      const queueName = literalText(first) ?? first?.text ?? "";
      if (!queueName) return;
      out.jobs.push({
        name: ctor === "CronJob" ? `cron ${queueName}` : `queue ${queueName}`,
        kind: ctor === "CronJob" ? "cron" : "queue",
        schedule: ctor === "CronJob" ? queueName : null,
        span: spanOf(n),
        filePath: file.path,
        handlerName: secondIdentifier(args),
      });
    }
  });
}
