'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requireCapability, supabaseServer } from '@/lib/auth';

/**
 * Knowledge base actions.
 *
 * Upload and crawl both create a record in `queued` and return immediately.
 * Extraction and embedding happen in the worker plane — doing them inline
 * would block a server action for however long a 200-page PDF takes, which is
 * well past any reasonable request timeout.
 */

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'text/plain',
  'text/csv',
  'text/markdown',
]);

export async function uploadDocument(formData: FormData): Promise<Result<{ id: string }>> {
  const session = await requireCapability('knowledge.manage');

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return err(appError('VALIDATION', 'Choose a file to upload.', { field: 'file' }));
  }

  if (file.size === 0) {
    return err(appError('VALIDATION', 'That file is empty.', { field: 'file' }));
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return err(
      appError('VALIDATION', 'Files must be under 50 MB. Split larger documents.', {
        field: 'file',
      }),
    );
  }

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return err(
      appError(
        'VALIDATION',
        'We support PDF, Word, PowerPoint, Excel, CSV and plain text.',
        { field: 'file' },
      ),
    );
  }

  const supabase = await supabaseServer();

  // Create the row first so the storage key can reference its id — a file in
  // the bucket with no matching row would be invisible and un-deletable
  // through the UI.
  const { data: document, error: insertError } = await supabase
    .from('kb_documents')
    .insert({
      tenant_id: session.tenantId,
      title: file.name,
      source: 'upload',
      mime_type: file.type,
      byte_size: file.size,
      status: 'queued',
    })
    .select('id')
    .single();

  if (insertError || !document) {
    return err(appError('INTERNAL', 'We could not save that document. Try again.'));
  }

  // Tenant id is the first path segment — the storage RLS policies key off it.
  const storagePath = `${session.tenantId}/${document.id}/${sanitizeFilename(file.name)}`;

  const { error: uploadError } = await supabase.storage
    .from('knowledge')
    .upload(storagePath, file, { contentType: file.type, upsert: false });

  if (uploadError) {
    // Roll back the row so a failed upload does not leave a document stuck in
    // `queued` forever with nothing for the worker to fetch.
    await supabase.from('kb_documents').delete().eq('id', document.id);
    return err(appError('INTERNAL', 'The upload did not complete. Try again.'));
  }

  await supabase
    .from('kb_documents')
    .update({ storage_path: storagePath })
    .eq('id', document.id);

  // Extraction and embedding can take well past a request timeout for a large
  // file, so the actual work happens in the worker plane — this just queues it.
  await supabase.rpc('enqueue_job', {
    p_kind: 'ingest_document',
    p_payload: { documentId: document.id },
  });

  revalidatePath('/knowledge');
  return ok({ id: document.id });
}

const crawlSchema = z.object({
  rootUrl: z
    .string()
    .trim()
    .min(1, 'Enter your website address.')
    .transform((value) => (/^https?:\/\//i.test(value) ? value : `https://${value}`))
    .pipe(z.string().url('That does not look like a valid web address.')),
  maxPages: z.coerce.number().int().min(1).max(500).default(50),
  maxDepth: z.coerce.number().int().min(1).max(6).default(3),
});

export async function startCrawl(formData: FormData): Promise<Result<{ id: string }>> {
  const session = await requireCapability('knowledge.manage');

  const parsed = crawlSchema.safeParse({
    rootUrl: formData.get('rootUrl'),
    maxPages: formData.get('maxPages') ?? undefined,
    maxDepth: formData.get('maxDepth') ?? undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(
      appError('VALIDATION', issue?.message ?? 'Check the address and try again.', {
        field: 'rootUrl',
      }),
    );
  }

  // Block private and loopback addresses. A crawler that will fetch any URL a
  // user supplies is an SSRF primitive — it can be pointed at internal
  // services and the response returned as "knowledge".
  const hostCheck = assertPublicHost(parsed.data.rootUrl);
  if (!hostCheck.ok) return hostCheck;

  const supabase = await supabaseServer();

  const { data: existing } = await supabase
    .from('crawl_jobs')
    .select('id')
    .eq('tenant_id', session.tenantId)
    .in('status', ['queued', 'running'])
    .maybeSingle();

  if (existing) {
    return err(
      appError('CONFLICT', 'A crawl is already running. Wait for it to finish first.'),
    );
  }

  const { data: job, error } = await supabase
    .from('crawl_jobs')
    .insert({
      tenant_id: session.tenantId,
      root_url: parsed.data.rootUrl,
      max_pages: parsed.data.maxPages,
      max_depth: parsed.data.maxDepth,
      status: 'queued',
    })
    .select('id')
    .single();

  if (error || !job) {
    return err(appError('INTERNAL', 'We could not start the crawl. Try again.'));
  }

  await supabase.rpc('enqueue_job', {
    p_kind: 'crawl_website',
    p_payload: { crawlJobId: job.id },
  });

  revalidatePath('/knowledge');
  return ok({ id: job.id });
}

export async function deleteDocument(documentId: string): Promise<Result<null>> {
  await requireCapability('knowledge.manage');

  const parsed = z.string().uuid().safeParse(documentId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown document.'));

  const supabase = await supabaseServer();

  // Soft delete. Retrieval filters on `deleted_at`, so the document stops
  // being used immediately, but a conversation that cited it can still be
  // traced back to what the AI actually saw.
  const { error } = await supabase
    .from('kb_documents')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', parsed.data);

  if (error) return err(appError('INTERNAL', 'We could not remove that document.'));

  revalidatePath('/knowledge');
  return ok(null);
}

function sanitizeFilename(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 120);
}

/** Rejects loopback, link-local and RFC1918 addresses (SSRF guard). */
function assertPublicHost(url: string): Result<null> {
  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return err(appError('VALIDATION', 'That does not look like a valid web address.'));
  }

  const blocked =
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.internal') ||
    hostname === '0.0.0.0' ||
    /^127\./.test(hostname) ||
    /^10\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname) ||
    /^169\.254\./.test(hostname) ||
    hostname === '[::1]' ||
    hostname.startsWith('[fd') ||
    hostname.startsWith('[fe80');

  if (blocked) {
    return err(
      appError('VALIDATION', 'Enter a public website address.', { field: 'rootUrl' }),
    );
  }

  return ok(null);
}
