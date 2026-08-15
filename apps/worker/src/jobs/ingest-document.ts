import { createHash } from 'node:crypto';
import { extractDocument, chunkText } from '@arvo/core';
import { serviceClient } from '../internal/service-client';
import { extractionAdapters } from './extraction-adapters';
import { embedAndStoreChunks } from './embedding';
import type { JobHandler } from '../queue';

/**
 * Document ingestion: fetch → extract → chunk → embed → mark indexed.
 *
 * Each stage updates `kb_documents.status` so the knowledge library screen
 * shows real progress rather than a spinner that means nothing. A failure at
 * any stage writes `error_message` — the exact text the customer sees on the
 * document detail page — and marks the job non-retryable when the cause is the
 * file itself (bad PDF), retryable when it might be transient (provider error).
 */

export interface IngestDocumentPayload {
  documentId: string;
}

class NonRetryableJobError extends Error {
  readonly retryable = false;
}

export const ingestDocument: JobHandler = async (job) => {
  const payload = job.payload as unknown as IngestDocumentPayload;
  const documentId = payload.documentId;

  if (!documentId) {
    throw new NonRetryableJobError('ingest_document job missing documentId');
  }

  const db = serviceClient();

  const { data: document, error: fetchError } = await db
    .from('kb_documents')
    .select('*')
    .eq('id', documentId)
    .eq('tenant_id', job.tenant_id)
    .maybeSingle();

  if (fetchError || !document) {
    throw new NonRetryableJobError(`Document ${documentId} not found`);
  }

  if (!document.storage_path) {
    throw new NonRetryableJobError(`Document ${documentId} has no storage path`);
  }

  await db.from('kb_documents').update({ status: 'extracting' }).eq('id', documentId);

  // --- Fetch from storage --------------------------------------------------
  const { data: fileBlob, error: downloadError } = await db.storage
    .from('knowledge')
    .download(document.storage_path);

  if (downloadError || !fileBlob) {
    await markFailed(documentId, 'We could not read the uploaded file. Try uploading it again.');
    throw new Error(`Storage download failed: ${downloadError?.message ?? 'no data'}`);
  }

  const buffer = new Uint8Array(await fileBlob.arrayBuffer());

  // Content hash, so a re-upload of an unchanged file skips re-embedding —
  // embedding spend is metered per tenant and re-doing unchanged work wastes it.
  const checksum = createHash('sha256').update(buffer).digest('hex');

  if (document.checksum === checksum && document.status !== 'failed') {
    await db
      .from('kb_documents')
      .update({ status: 'indexed', indexed_at: new Date().toISOString() })
      .eq('id', documentId);
    return;
  }

  // --- Extract --------------------------------------------------------------
  const extraction = await extractDocument(
    buffer,
    document.mime_type ?? 'application/octet-stream',
    extractionAdapters,
  );

  if (!extraction.ok) {
    await markFailed(documentId, extraction.error.message);
    // A bad file will not extract successfully on retry — this is a
    // non-retryable outcome, not a transient failure.
    return;
  }

  await db.from('kb_documents').update({ status: 'embedding' }).eq('id', documentId);

  // --- Chunk ------------------------------------------------------------------
  const chunks = extraction.value.pages.flatMap((page) =>
    chunkText(
      page.content,
      {},
      {
        ...(page.page !== undefined && { page: page.page }),
        ...(page.section !== undefined && { section: page.section }),
        ...(document.source_url && { url: document.source_url }),
      },
    ),
  );

  if (chunks.length === 0) {
    await markFailed(
      documentId,
      'This document produced no usable content once processed.',
    );
    return;
  }

  // Replace rather than append: a re-ingested document (checksum changed)
  // should not accumulate stale chunks from its previous version alongside
  // new ones — that would silently double the retrieval weight of unchanged
  // sections and duplicate cost.
  await db.from('kb_chunks').delete().eq('document_id', documentId);

  // --- Embed & store --------------------------------------------------------
  await embedAndStoreChunks({
    tenantId: job.tenant_id,
    documentId,
    chunks: chunks.map((c) => ({
      content: c.content,
      chunkIndex: c.index,
      tokenCount: c.tokenCount,
      metadata: c.metadata,
    })),
  });

  await db
    .from('kb_documents')
    .update({
      status: 'indexed',
      checksum,
      indexed_at: new Date().toISOString(),
      error_message: null,
      ...(extraction.value.metadata.title &&
        !document.title.trim() && { title: extraction.value.metadata.title }),
    })
    .eq('id', documentId);
};

async function markFailed(documentId: string, message: string): Promise<void> {
  await serviceClient()
    .from('kb_documents')
    .update({ status: 'failed', error_message: message })
    .eq('id', documentId);
}
