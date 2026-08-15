import { providers } from '@arvo/providers';
import { serviceClient } from '../internal/service-client';

/**
 * Embeds chunks in provider-sized batches and writes them alongside a usage
 * event for every batch, so a runaway document (say, a 3,000-page manual)
 * shows up in the tenant's cost dashboard in near real time rather than as one
 * lump sum after the whole job finishes.
 */

export interface ChunkToEmbed {
  content: string;
  chunkIndex: number;
  tokenCount: number;
  metadata: Record<string, unknown>;
}

export async function embedAndStoreChunks(input: {
  tenantId: string;
  documentId: string;
  chunks: ChunkToEmbed[];
}): Promise<void> {
  const { tenantId, documentId, chunks } = input;
  if (chunks.length === 0) return;

  const db = serviceClient();
  const embedder = await providers().embedding(tenantId);

  for (const batch of batches(chunks, embedder.maxBatchSize)) {
    const response = await embedder.embed({ input: batch.map((c) => c.content) });

    const rows = batch.map((chunk, i) => ({
      tenant_id: tenantId,
      document_id: documentId,
      chunk_index: chunk.chunkIndex,
      content: chunk.content,
      token_count: chunk.tokenCount,
      // pgvector accepts the bracketed literal form over the wire.
      embedding: `[${response.embeddings[i]!.join(',')}]`,
      metadata: chunk.metadata,
    }));

    const { error } = await db.from('kb_chunks').insert(rows as never);
    if (error) {
      throw new Error(`Failed to store embedded chunks: ${error.message}`);
    }

    await db.rpc('record_usage', {
      p_tenant_id: tenantId,
      p_metric: 'embedding_tokens',
      p_quantity: response.usage.promptTokens,
      p_unit_cost: embedder.costPer1MTokens / 1_000_000,
      p_provider: embedder.name,
    });
  }
}

function* batches<T>(items: T[], size: number): Generator<T[]> {
  for (let i = 0; i < items.length; i += size) {
    yield items.slice(i, i + size);
  }
}
