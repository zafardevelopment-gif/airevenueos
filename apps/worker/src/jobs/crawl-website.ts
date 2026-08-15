import { htmlToText, chunkText } from '@arvo/core';
import { serviceClient } from '../internal/service-client';
import { embedAndStoreChunks } from './embedding';
import type { JobHandler } from '../queue';

/**
 * Website crawler.
 *
 * Breadth-first within the same origin, honouring robots.txt, bounded by both
 * page count and link depth. Each page becomes its own `kb_documents` row —
 * not one giant document — so a customer can see exactly which pages were
 * read and remove one without losing the rest of the site.
 *
 * This is server-side code fetching URLs on the tenant's behalf, so it
 * re-checks the same private-network guard the enqueue-side action applies.
 * Trusting that check alone would mean a compromised or buggy caller could
 * queue a crawl job that reaches an internal service — defence in depth, not
 * redundant paranoia.
 */

export interface CrawlWebsitePayload {
  crawlJobId: string;
}

const USER_AGENT = 'AIRevenueOS-Crawler/1.0 (+https://airevenueos.example/crawler)';
const FETCH_TIMEOUT_MS = 15_000;
const MAX_PAGE_BYTES = 5 * 1024 * 1024;

class NonRetryableJobError extends Error {
  readonly retryable = false;
}

export const crawlWebsite: JobHandler = async (job) => {
  const payload = job.payload as unknown as CrawlWebsitePayload;
  const db = serviceClient();

  const { data: crawlJob } = await db
    .from('crawl_jobs')
    .select('*')
    .eq('id', payload.crawlJobId)
    .eq('tenant_id', job.tenant_id)
    .maybeSingle();

  if (!crawlJob) {
    throw new NonRetryableJobError(`Crawl job ${payload.crawlJobId} not found`);
  }

  const rootUrl = new URL(crawlJob.root_url);
  assertPublicHost(rootUrl.hostname);

  await db
    .from('crawl_jobs')
    .update({ status: 'running', started_at: new Date().toISOString() })
    .eq('id', crawlJob.id);

  const robots = await fetchRobotsRules(rootUrl.origin);

  const visited = new Set<string>();
  const queue: { url: string; depth: number }[] = [{ url: rootUrl.toString(), depth: 0 }];

  let pagesFound = 0;
  let pagesIndexed = 0;
  let pagesSkipped = 0;

  while (queue.length > 0 && pagesFound < crawlJob.max_pages) {
    const next = queue.shift()!;
    const normalized = normalizeUrl(next.url);
    if (visited.has(normalized)) continue;
    visited.add(normalized);

    if (!robots.isAllowed(next.url)) {
      pagesSkipped++;
      continue;
    }

    pagesFound++;

    try {
      const page = await fetchPage(next.url);
      if (!page) {
        pagesSkipped++;
        continue;
      }

      const { text, title } = htmlToText(page.html);
      if (text.trim().length < 50) {
        pagesSkipped++;
        continue;
      }

      await indexPage(job.tenant_id, next.url, title ?? next.url, text);
      pagesIndexed++;

      if (next.depth < crawlJob.max_depth) {
        for (const link of extractLinks(page.html, next.url, rootUrl.origin)) {
          if (!visited.has(normalizeUrl(link))) {
            queue.push({ url: link, depth: next.depth + 1 });
          }
        }
      }
    } catch (cause) {
      console.error('[crawl] page failed', { url: next.url, cause });
      pagesSkipped++;
    }

    // Progress is written per page, not just at the end, so the crawl manager
    // screen shows movement during a run that can take several minutes.
    await db
      .from('crawl_jobs')
      .update({ pages_found: pagesFound, pages_indexed: pagesIndexed, pages_skipped: pagesSkipped })
      .eq('id', crawlJob.id);
  }

  await db
    .from('crawl_jobs')
    .update({ status: 'completed', finished_at: new Date().toISOString() })
    .eq('id', crawlJob.id);
};

async function indexPage(
  tenantId: string,
  url: string,
  title: string,
  text: string,
): Promise<void> {
  const db = serviceClient();

  const { data: document, error } = await db
    .from('kb_documents')
    .insert({
      tenant_id: tenantId,
      title,
      source: 'website_crawl',
      source_url: url,
      status: 'embedding',
      mime_type: 'text/html',
    })
    .select('id')
    .single();

  if (error || !document) {
    throw new Error(`Failed to create document for ${url}: ${error?.message}`);
  }

  const chunks = chunkText(text, {}, { url });
  if (chunks.length === 0) {
    await db.from('kb_documents').update({ status: 'failed', error_message: 'No usable content.' }).eq('id', document.id);
    return;
  }

  await embedAndStoreChunks({
    tenantId,
    documentId: document.id,
    chunks: chunks.map((c) => ({
      content: c.content,
      chunkIndex: c.index,
      tokenCount: c.tokenCount,
      metadata: c.metadata,
    })),
  });

  await db
    .from('kb_documents')
    .update({ status: 'indexed', indexed_at: new Date().toISOString() })
    .eq('id', document.id);
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

async function fetchPage(url: string): Promise<{ html: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!response.ok) return null;

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('text/html')) return null;

    const contentLength = Number(response.headers.get('content-length') ?? '0');
    if (contentLength > MAX_PAGE_BYTES) return null;

    // Guard against a missing/lying content-length header by capping the
    // actual read, not just trusting what the server claims.
    const reader = response.body?.getReader();
    if (!reader) return { html: await response.text() };

    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PAGE_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }

    const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf-8');
    return { html };
  } finally {
    clearTimeout(timeout);
  }
}

// ---------------------------------------------------------------------------
// robots.txt
// ---------------------------------------------------------------------------

interface RobotsRules {
  isAllowed(url: string): boolean;
}

/**
 * Minimal robots.txt parser: only the `User-agent: *` group's `Disallow`
 * lines, longest-match-wins per the de facto standard. Crawl-delay and sitemap
 * directives are ignored — this crawler already rate-limits itself through
 * the page count / depth bounds rather than a per-request delay.
 */
async function fetchRobotsRules(origin: string): Promise<RobotsRules> {
  try {
    const response = await fetch(`${origin}/robots.txt`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) return { isAllowed: () => true };

    const body = await response.text();
    const disallowed = parseDisallowRules(body);

    return {
      isAllowed(url: string) {
        const path = new URL(url).pathname;
        const match = disallowed
          .filter((rule) => path.startsWith(rule))
          .sort((a, b) => b.length - a.length)[0];
        return match === undefined;
      },
    };
  } catch {
    // Unreachable robots.txt should not block a crawl the customer explicitly
    // requested — default to allowed, same as most crawlers do.
    return { isAllowed: () => true };
  }
}

function parseDisallowRules(robotsTxt: string): string[] {
  const lines = robotsTxt.split('\n').map((l) => l.trim());
  const rules: string[] = [];
  let inWildcardGroup = false;

  for (const line of lines) {
    const [rawKey, ...rest] = line.split(':');
    const key = rawKey?.trim().toLowerCase();
    const value = rest.join(':').trim();

    if (key === 'user-agent') {
      inWildcardGroup = value === '*';
    } else if (key === 'disallow' && inWildcardGroup && value) {
      rules.push(value);
    }
  }

  return rules;
}

// ---------------------------------------------------------------------------
// Link extraction
// ---------------------------------------------------------------------------

function extractLinks(html: string, baseUrl: string, allowedOrigin: string): string[] {
  const links = new Set<string>();
  const hrefPattern = /<a[^>]+href=["']([^"'#]+)["']/gi;

  for (const match of html.matchAll(hrefPattern)) {
    const href = match[1];
    if (!href) continue;

    try {
      const resolved = new URL(href, baseUrl);
      if (resolved.origin !== allowedOrigin) continue; // same-origin only
      if (!/^https?:$/.test(resolved.protocol)) continue;
      if (/\.(pdf|jpg|jpeg|png|gif|svg|zip|mp4|css|js)$/i.test(resolved.pathname)) continue;

      links.add(resolved.toString());
    } catch {
      // Malformed href attribute — skip rather than fail the whole page.
    }
  }

  return [...links];
}

function normalizeUrl(url: string): string {
  const parsed = new URL(url);
  parsed.hash = '';
  if (parsed.pathname !== '/' && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1);
  }
  return parsed.toString();
}

/**
 * Same guard as the enqueue-side server action, re-applied here.
 *
 * The worker fetches URLs unsupervised and on a schedule the customer does not
 * control turn-by-turn, so it must not trust that the row it is processing was
 * validated correctly upstream.
 */
function assertPublicHost(hostname: string): void {
  const host = hostname.toLowerCase();
  const blocked =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host);

  if (blocked) {
    throw new NonRetryableJobError(`Refusing to crawl private/internal host: ${hostname}`);
  }
}
