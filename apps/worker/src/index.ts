import { JobQueue, installShutdownHandlers } from './queue';
import { ingestDocument } from './jobs/ingest-document';
import { crawlWebsite } from './jobs/crawl-website';
import { processMessage } from './jobs/process-message';
import { createDndScrubHandler } from './jobs/dnd-scrub';
import { processDataRequest } from './jobs/data-request';
import { campaignTick } from './jobs/campaign-tick';
import { startCampaignScheduler } from './jobs/campaign-scheduler';
import { analyticsRollup } from './jobs/analytics-rollup';
import { startAnalyticsScheduler } from './jobs/analytics-scheduler';
import { learningLoop } from './jobs/learning-loop';
import { startLearningLoopScheduler } from './jobs/learning-loop-scheduler';
import { usageCapMonitor } from './jobs/usage-cap-monitor';
import { startUsageCapScheduler } from './jobs/usage-cap-scheduler';
import { invoiceGeneration } from './jobs/invoice-generation';
import { startInvoiceScheduler } from './jobs/invoice-scheduler';
import { syncCalendarEvent } from './jobs/sync-calendar-event';
import { providers } from '@arvo/providers';

/**
 * Worker entrypoint.
 *
 * A long-running process rather than a serverless function: ingestion of a
 * large PDF or a multi-page crawl runs well past any reasonable request
 * timeout, and this is the container that Phase 4's voice media plane will
 * live alongside.
 */

const REQUIRED_ENV = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'OPENAI_API_KEY',
] as const;

function assertEnv(): void {
  const missing = REQUIRED_ENV.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

function main(): void {
  assertEnv();

  providers({
    platformDefaults: {
      openaiApiKey: process.env.OPENAI_API_KEY,
      openrouterApiKey: process.env.OPENROUTER_API_KEY,
    },
  });

  const workerId = `worker-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const queue = new JobQueue({ workerId });

  queue.on('ingest_document', ingestDocument);
  queue.on('crawl_website', crawlWebsite);
  queue.on('process_message', processMessage);
  // No DND provider adapter ships yet (see docs/PHASE-5-SUMMARY.md) — the
  // handler runs and logs a warning rather than silently doing nothing, so a
  // queued scrub job is visibly a no-op instead of invisibly one.
  queue.on('dnd_scrub', createDndScrubHandler(null));
  queue.on('process_data_request', processDataRequest);
  queue.on('campaign_tick', campaignTick);
  queue.on('analytics_rollup', analyticsRollup);
  queue.on('learning_loop', learningLoop);
  queue.on('usage_cap_monitor', usageCapMonitor);
  queue.on('invoice_generation', invoiceGeneration);
  /*
   * Runs whether or not GOOGLE_OAUTH_* is configured. Without credentials the
   * handler raises a non-retryable configuration error rather than silently
   * dropping the job, so a misconfigured worker is visible in the failed-jobs
   * list instead of producing meetings that never appear on anyone's calendar.
   */
  queue.on('sync_calendar_event', syncCalendarEvent);

  installShutdownHandlers(queue);
  queue.start();

  const stopCampaignScheduler = startCampaignScheduler();
  const stopAnalyticsScheduler = startAnalyticsScheduler();
  const stopLearningLoopScheduler = startLearningLoopScheduler();
  const stopUsageCapScheduler = startUsageCapScheduler();
  const stopInvoiceScheduler = startInvoiceScheduler();
  const stopSchedulers = () => {
    stopCampaignScheduler();
    stopAnalyticsScheduler();
    stopLearningLoopScheduler();
    stopUsageCapScheduler();
    stopInvoiceScheduler();
  };
  process.on('SIGTERM', stopSchedulers);
  process.on('SIGINT', stopSchedulers);
}

main();
