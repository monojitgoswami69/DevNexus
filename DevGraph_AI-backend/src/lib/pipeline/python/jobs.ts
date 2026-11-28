import type { FileParseResult } from "@/lib/pipeline/types";

// ─── Jobs (Celery-style task decorators) ──────────────────────────────────────

/**
 * Task/queue decorator patterns: @celery_app.task, @app.task, @shared_task,
 * @celery.periodic_task, @crontab(...). FastAPI/Flask route decorators are
 * handled elsewhere and never match.
 */
const JOB_DECORATOR = /(?:^|\.)\s*(?:shared_task|periodic_task|task|crontab)\s*(?:\(|$)/;

const CRON_DECORATOR = /crontab|periodic_task|schedule\s*=/i;

export function collectJobs(result: FileParseResult): void {
  for (const fn of result.functions) {
    for (const decorator of fn.decorators) {
      if (!JOB_DECORATOR.test(decorator)) continue;
      const scheduleMatch = decorator.match(/crontab\s*\(\s*["']([^"']+)["']|schedule\s*=\s*["']?([\w.*\-/]+)["']?/);
      result.jobs.push({
        name: fn.name,
        kind: CRON_DECORATOR.test(decorator) ? "cron" : "queue",
        schedule: scheduleMatch?.[1] ?? scheduleMatch?.[2] ?? null,
        span: fn.span,
        filePath: fn.filePath,
        handlerName: fn.name,
      });
      break; // one job per function
    }
  }
}
