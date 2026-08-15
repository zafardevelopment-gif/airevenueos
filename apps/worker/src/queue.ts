import { serviceClient } from './internal/service-client';
import type { Database } from '@arvo/db';

/**
 * Job queue consumer.
 *
 * Polls `app.claim_jobs`, which uses `FOR UPDATE SKIP LOCKED` so multiple
 * worker processes can run against the same queue without serializing behind
 * each other. Each claimed job gets a lease (`locked_until`); if this process
 * crashes mid-job, the lease expires and another worker picks it up. That is
 * the entire failure-recovery story — no separate heartbeat service, no
 * distributed lock.
 */

type JobRow = Database['public']['Tables']['jobs']['Row'];

export interface JobHandler {
  (job: JobRow): Promise<void>;
}

export interface QueueOptions {
  /** Unique per process — appears in `locked_by`, useful when debugging stuck jobs. */
  workerId: string;
  pollIntervalMs?: number;
  batchSize?: number;
  leaseSeconds?: number;
}

const DEFAULTS = {
  pollIntervalMs: 2000,
  batchSize: 5,
  leaseSeconds: 300,
} as const;

export class JobQueue {
  private handlers = new Map<string, JobHandler>();
  private stopping = false;
  private inFlight = new Set<Promise<void>>();
  private pollTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: QueueOptions) {}

  on(kind: string, handler: JobHandler): this {
    if (this.handlers.has(kind)) {
      throw new Error(`Duplicate handler registered for job kind "${kind}".`);
    }
    this.handlers.set(kind, handler);
    return this;
  }

  start(): void {
    console.warn(`[queue] worker ${this.options.workerId} starting`, {
      kinds: [...this.handlers.keys()],
    });
    this.scheduleNextPoll(0);
  }

  /**
   * Stops claiming new work and waits for in-flight jobs to finish.
   *
   * A worker that exits immediately on SIGTERM abandons whatever it was
   * doing mid-job — the lease-based claim recovers that eventually, but "wait
   * for the current batch" is cheap and avoids the churn of every deploy
   * re-running jobs that were about to finish anyway.
   */
  async stop(timeoutMs = 30_000): Promise<void> {
    this.stopping = true;
    if (this.pollTimer) clearTimeout(this.pollTimer);

    console.warn(`[queue] worker ${this.options.workerId} draining`, {
      inFlight: this.inFlight.size,
    });

    const timeout = new Promise<void>((resolve) => setTimeout(resolve, timeoutMs));
    await Promise.race([Promise.all(this.inFlight), timeout]);
  }

  private scheduleNextPoll(delayMs: number): void {
    if (this.stopping) return;
    this.pollTimer = setTimeout(() => {
      this.pollOnce()
        .catch((cause: unknown) => {
          console.error('[queue] poll cycle threw', cause);
        })
        .finally(() => {
          this.scheduleNextPoll(this.options.pollIntervalMs ?? DEFAULTS.pollIntervalMs);
        });
    }, delayMs);
  }

  private async pollOnce(): Promise<void> {
    if (this.stopping) return;

    const { data: jobs, error } = await serviceClient().rpc('claim_jobs', {
      p_worker_id: this.options.workerId,
      p_limit: this.options.batchSize ?? DEFAULTS.batchSize,
      p_lease_secs: this.options.leaseSeconds ?? DEFAULTS.leaseSeconds,
    });

    if (error) {
      console.error('[queue] claim failed', error.message);
      return;
    }

    for (const job of jobs ?? []) {
      const promise = this.runJob(job).finally(() => this.inFlight.delete(promise));
      this.inFlight.add(promise);
    }
  }

  private async runJob(job: JobRow): Promise<void> {
    const handler = this.handlers.get(job.kind);

    if (!handler) {
      // A job kind with no registered handler is a deploy mismatch — the row
      // was enqueued by code that has since shipped ahead of this worker.
      // Failing it loudly beats leaving it silently stuck in `running`.
      await this.fail(job.id, `No handler registered for job kind "${job.kind}"`, false);
      return;
    }

    const startedAt = Date.now();
    try {
      await handler(job);
      await serviceClient().rpc('complete_job', { p_job_id: job.id });
      console.warn('[queue] completed', {
        kind: job.kind,
        id: job.id,
        ms: Date.now() - startedAt,
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      console.error('[queue] job failed', {
        kind: job.kind,
        id: job.id,
        attempt: job.attempts,
        error: message,
      });
      await this.fail(job.id, message, isRetryable(cause));
    }
  }

  private async fail(jobId: number, message: string, retryable: boolean): Promise<void> {
    await serviceClient().rpc('fail_job', {
      p_job_id: jobId,
      p_error: message.slice(0, 2000),
      p_retryable: retryable,
    });
  }
}

/**
 * Distinguishes transient failures (network blip, rate limit) from permanent
 * ones (malformed input, unsupported file type) so the retry loop does not
 * burn three attempts on a job that will never succeed.
 */
function isRetryable(cause: unknown): boolean {
  if (cause && typeof cause === 'object' && 'retryable' in cause) {
    return Boolean(cause.retryable);
  }
  return true;
}

/** Wires SIGTERM/SIGINT to a graceful drain — container orchestrators send SIGTERM on deploy. */
export function installShutdownHandlers(queue: JobQueue): void {
  let shuttingDown = false;

  const handler = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.warn(`[queue] received ${signal}, draining`);

    queue
      .stop()
      .then(() => {
        console.warn('[queue] drained, exiting');
        process.exit(0);
      })
      .catch((cause: unknown) => {
        console.error('[queue] error during shutdown', cause);
        process.exit(1);
      });
  };

  process.on('SIGTERM', () => handler('SIGTERM'));
  process.on('SIGINT', () => handler('SIGINT'));
}
