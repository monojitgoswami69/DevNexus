import { NextRequest, NextResponse } from "next/server";
import { ensureAccount } from "@/lib/accounts";
import type { JobPayload } from "@/lib/jobContract";
import { repo } from "@/lib/repo";
import { getSession } from "@/lib/session";
import { subscribeToIndexUpdates } from "../index-events";
import { getJobStatus } from "../job-status";

const STATUS_INTERVAL_MS = 2_000;
const HEARTBEAT_INTERVAL_MS = 10_000;
const CONNECTION_LIFETIME_MS = 25_000;
const encoder = new TextEncoder();

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const jobId = req.nextUrl.searchParams.get("job_id");
  const indexId = req.nextUrl.searchParams.get("index_id");
  if (!jobId || !indexId || jobId.length > 200 || indexId.length > 200) {
    return NextResponse.json({ error: "job_id and index_id are required." }, { status: 400 });
  }

  let userId: string;
  try {
    const user = await ensureAccount(session);
    const index = await repo.getIndexSummary(indexId);
    if (index?.userId !== user.id) {
      return NextResponse.json({ error: "Index not found." }, { status: 404 });
    }
    userId = user.id;
  } catch (error) {
    console.error("Analysis stream authorization error:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Unable to read job status." }, { status: 500 });
  }

  const disconnect = new AbortController();
  const signal = AbortSignal.any([req.signal, disconnect.signal, AbortSignal.timeout(CONNECTION_LIFETIME_MS)]);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let notified = false;
      let wake: (() => void) | undefined;
      const unsubscribe = subscribeToIndexUpdates(indexId, () => {
        notified = true;
        wake?.();
      });

      function waitForUpdate() {
        if (notified || signal.aborted) return;
        return new Promise<void>(resolve => {
          const timer = setTimeout(finish, STATUS_INTERVAL_MS);
          function finish() {
            clearTimeout(timer);
            signal.removeEventListener("abort", finish);
            wake = undefined;
            resolve();
          }
          wake = finish;
          signal.addEventListener("abort", finish, { once: true });
        });
      }

      const watch = async () => {
        try {
          controller.enqueue(encoder.encode("retry: 1000\n: connected\n\n"));
          let lastPayload: string | undefined;
          let lastSentAt = Date.now();
          while (!signal.aborted) {
            notified = false;
            const response = await getJobStatus({ jobId, indexId, userId, statusOnly: true, signal });
            if (signal.aborted) break;
            if (!response.ok && response.status !== 409) {
              const errorPayload = await response.text().catch(() => '');
              if (!signal.aborted) {
                let message = `Analysis status returned HTTP ${response.status}.`;
                try {
                  const parsed = JSON.parse(errorPayload) as { error?: unknown };
                  if (typeof parsed.error === 'string') message = parsed.error;
                } catch { /* keep fallback message */ }
                controller.enqueue(encoder.encode(`event: stream_error\ndata: ${JSON.stringify({ status: response.status, error: message })}\n\n`));
              }
              break;
            }

            const payload = await response.text();
            if (signal.aborted) break;
            if (response.status === 409) {
              controller.enqueue(encoder.encode(`event: superseded\ndata: ${payload}\n\n`));
              break;
            }

            const job = JSON.parse(payload) as JobPayload;
            if (payload !== lastPayload) {
              controller.enqueue(encoder.encode(`event: job\ndata: ${payload}\n\n`));
              lastPayload = payload;
              lastSentAt = Date.now();
            } else if (Date.now() - lastSentAt >= HEARTBEAT_INTERVAL_MS) {
              controller.enqueue(encoder.encode(": keepalive\n\n"));
              lastSentAt = Date.now();
            }
            if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") break;
            await waitForUpdate();
          }
        } catch (error) {
          if (!signal.aborted) {
            console.error("Analysis stream error:", error instanceof Error ? error.message : "unknown error");
          }
        } finally {
          unsubscribe();
          if (!disconnect.signal.aborted) controller.close();
        }
      };

      void watch();
    },
    cancel() {
      disconnect.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
