/**
 * Text chunking for retrieval.
 *
 * Chunking is the highest-leverage decision in a RAG pipeline and the one most
 * often done carelessly. Split mid-sentence and the embedding represents a
 * fragment nobody would ever ask about; split too large and one chunk covers
 * three topics, so its vector sits between all of them and matches none well.
 *
 * The strategy here is recursive structural splitting: prefer paragraph
 * breaks, fall back to sentences, then words, and only ever split mid-word as
 * a last resort. Chunks overlap so a fact spanning a boundary survives in at
 * least one of them.
 */

export interface Chunk {
  content: string;
  index: number;
  tokenCount: number;
  metadata: ChunkMetadata;
}

/**
 * The index signature lets a `ChunkMetadata` be written directly into a jsonb
 * column without a cast at every call site in the worker — it is stored as-is.
 */
export interface ChunkMetadata {
  /** Nearest preceding heading — cited in the UI so answers are traceable. */
  heading?: string;
  page?: number;
  url?: string;
  section?: string;
  [key: string]: unknown;
}

export interface ChunkOptions {
  maxTokens?: number;
  overlapTokens?: number;
  /** Chunks shorter than this are merged forward; they carry no useful signal. */
  minTokens?: number;
}

const DEFAULTS = {
  // ~400 tokens ≈ 3 short paragraphs: large enough to hold a complete thought
  // like a pricing tier with its caveats, small enough that its embedding is
  // still about one thing.
  maxTokens: 400,
  // 15% overlap. Enough that a sentence straddling a boundary appears whole in
  // one chunk; more than this mostly duplicates embedding spend.
  overlapTokens: 60,
  minTokens: 50,
} as const;

/**
 * Token estimate.
 *
 * Deliberately not a real tokenizer: loading tiktoken costs ~2MB and a startup
 * penalty in every worker, and this value only needs to be good enough to size
 * chunks. English averages ~4 characters per token; we bias slightly
 * conservative so chunks land under the limit rather than over.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.8);
}

/** Paragraph boundaries — blank lines, or a newline before a list/heading marker. */
const PARAGRAPH_BREAK = /\n\s*\n|\n(?=[-*•]\s|\d+[.)]\s|#{1,6}\s)/;

/** Sentence boundaries. Avoids splitting on common abbreviations and decimals. */
const SENTENCE_BREAK =
  /(?<![A-Z][a-z]\.)(?<!\b(?:Mr|Mrs|Ms|Dr|Inc|Ltd|Pvt|Co|St|vs|etc|No|Rs)\.)(?<!\d\.)(?<=[.!?])\s+(?=[A-Z"'(])/;

const MARKDOWN_HEADING = /^(#{1,6})\s+(.+)$/;

export function chunkText(
  text: string,
  options: ChunkOptions = {},
  baseMetadata: ChunkMetadata = {},
): Chunk[] {
  const maxTokens = options.maxTokens ?? DEFAULTS.maxTokens;
  const overlapTokens = options.overlapTokens ?? DEFAULTS.overlapTokens;
  const minTokens = options.minTokens ?? DEFAULTS.minTokens;

  const normalized = normalizeWhitespace(text);
  if (!normalized) return [];

  const blocks = splitIntoBlocks(normalized, maxTokens);
  const chunks: Chunk[] = [];

  let buffer: string[] = [];
  let bufferTokens = 0;
  let currentHeading: string | undefined;

  /**
   * The heading that applies to the text currently in `buffer`.
   *
   * Tracked separately from `currentHeading` because a heading block advances
   * `currentHeading` immediately, while the buffer it flushes still belongs to
   * the *previous* section. Reading `currentHeading` at flush time would label
   * every section with the heading that follows it.
   */
  let bufferHeading: string | undefined;

  const flush = () => {
    if (buffer.length === 0) return;

    const content = buffer.join('\n\n').trim();
    if (!content) {
      buffer = [];
      bufferTokens = 0;
      return;
    }

    chunks.push({
      content,
      index: chunks.length,
      tokenCount: estimateTokens(content),
      metadata: {
        ...baseMetadata,
        ...(bufferHeading !== undefined && { heading: bufferHeading }),
      },
    });

    // Carry the tail forward so a fact split across the boundary appears whole
    // in the next chunk too.
    buffer = overlapTokens > 0 ? tailWithin(content, overlapTokens) : [];
    bufferTokens = buffer.reduce((sum, part) => sum + estimateTokens(part), 0);
  };

  for (const block of blocks) {
    const headingMatch = MARKDOWN_HEADING.exec(block.trim());
    if (headingMatch?.[2]) {
      // A heading starts a new topic — flush so the previous section's
      // embedding is not diluted by the next one's opening lines. Overlap is
      // dropped here for the same reason: carrying the tail of the previous
      // section across a topic boundary is exactly what we are avoiding.
      flush();
      currentHeading = headingMatch[2].trim();
      buffer = [];
      bufferTokens = 0;
      continue;
    }

    // First content after a heading adopts it.
    if (buffer.length === 0) {
      bufferHeading = currentHeading;
    }

    const blockTokens = estimateTokens(block);

    if (bufferTokens + blockTokens > maxTokens && bufferTokens >= minTokens) {
      flush();
      bufferHeading = currentHeading;
    }

    buffer.push(block);
    bufferTokens += blockTokens;
  }

  flush();

  return mergeUndersized(chunks, minTokens);
}

/**
 * Splits text into blocks no larger than `maxTokens`, descending through
 * paragraph → sentence → word boundaries.
 */
function splitIntoBlocks(text: string, maxTokens: number): string[] {
  const blocks: string[] = [];

  for (const paragraph of text.split(PARAGRAPH_BREAK)) {
    const trimmed = paragraph.trim();
    if (!trimmed) continue;

    if (estimateTokens(trimmed) <= maxTokens) {
      blocks.push(trimmed);
      continue;
    }

    // Oversized paragraph — a wall of text, or a table flattened to prose.
    let sentenceBuffer = '';
    for (const sentence of trimmed.split(SENTENCE_BREAK)) {
      const candidate = sentenceBuffer ? `${sentenceBuffer} ${sentence}` : sentence;

      if (estimateTokens(candidate) > maxTokens) {
        if (sentenceBuffer) blocks.push(sentenceBuffer.trim());

        if (estimateTokens(sentence) > maxTokens) {
          // A single sentence over the limit. Rare, but real: minified HTML
          // text, or a long comma-separated list. Split on words rather than
          // characters so words stay intact.
          blocks.push(...splitOnWords(sentence, maxTokens));
          sentenceBuffer = '';
        } else {
          sentenceBuffer = sentence;
        }
      } else {
        sentenceBuffer = candidate;
      }
    }
    if (sentenceBuffer.trim()) blocks.push(sentenceBuffer.trim());
  }

  return blocks;
}

function splitOnWords(text: string, maxTokens: number): string[] {
  const parts: string[] = [];
  let current = '';

  for (const word of text.split(/\s+/)) {
    const candidate = current ? `${current} ${word}` : word;
    if (estimateTokens(candidate) > maxTokens && current) {
      parts.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }

  if (current) parts.push(current);
  return parts;
}

/** Returns trailing sentences fitting within `maxTokens`, for overlap. */
function tailWithin(content: string, maxTokens: number): string[] {
  const sentences = content.split(SENTENCE_BREAK);
  const tail: string[] = [];
  let tokens = 0;

  for (let i = sentences.length - 1; i >= 0; i--) {
    const sentence = sentences[i];
    if (!sentence) continue;

    const cost = estimateTokens(sentence);
    if (tokens + cost > maxTokens) break;

    tail.unshift(sentence);
    tokens += cost;
  }

  return tail.length > 0 ? [tail.join(' ')] : [];
}

/**
 * Merges runt chunks forward.
 *
 * A 12-token chunk like "Terms and conditions apply" embeds to a vector that
 * matches almost any query weakly and none strongly — it pollutes results
 * without ever being the right answer.
 *
 * Merging stops at heading boundaries. Two short sections under different
 * headings are still about different things, and combining them would undo
 * the split the heading logic deliberately made — the resulting embedding
 * would sit between both topics and rank well for neither.
 */
function mergeUndersized(chunks: Chunk[], minTokens: number): Chunk[] {
  if (chunks.length <= 1) return chunks;

  const merged: Chunk[] = [];

  for (const chunk of chunks) {
    const previous = merged[merged.length - 1];
    const sameSection = previous?.metadata.heading === chunk.metadata.heading;

    if (previous && sameSection && previous.tokenCount < minTokens) {
      previous.content = `${previous.content}\n\n${chunk.content}`;
      previous.tokenCount = estimateTokens(previous.content);
      continue;
    }

    merged.push({ ...chunk, index: merged.length });
  }

  return merged.map((chunk, index) => ({ ...chunk, index }));
}

/**
 * Collapses excess whitespace while preserving paragraph structure.
 *
 * Extracted PDF text is full of stray newlines from line wrapping; left alone
 * they defeat paragraph detection entirely.
 */
function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}
