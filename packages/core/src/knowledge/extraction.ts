import type { Result } from '../shared/result';
import { ok, err, appError } from '../shared/result';

/**
 * Document text extraction.
 *
 * `packages/core` stays dependency-free, so the actual parsers (pdf-parse,
 * mammoth, xlsx) are injected by the worker. This module owns the decisions
 * that matter for retrieval quality: what counts as a usable extraction, how
 * structure is preserved, and what to do when a file yields nothing.
 *
 * The last one matters most. A scanned PDF extracts to zero characters, and
 * the tempting behaviour — index it anyway and move on — produces a knowledge
 * base that looks populated but answers nothing. Failing loudly with a
 * specific reason is the only honest option.
 */

export type SupportedMimeType =
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  | 'text/plain'
  | 'text/markdown'
  | 'text/csv'
  | 'text/html';

export interface ExtractedPage {
  content: string;
  page?: number;
  /** Sheet name, slide title — whatever names this unit in its source. */
  section?: string;
}

export interface ExtractionResult {
  pages: ExtractedPage[];
  /** Total characters extracted, used for the empty-extraction check. */
  characterCount: number;
  metadata: {
    pageCount?: number;
    title?: string;
    author?: string;
  };
}

/**
 * Parsers supplied by the worker.
 *
 * Each returns raw text per unit; this module handles validation and
 * normalization so every format behaves identically downstream.
 */
export interface ExtractionAdapters {
  pdf: (buffer: Uint8Array) => Promise<{ pages: string[]; info?: Record<string, unknown> }>;
  docx: (buffer: Uint8Array) => Promise<{ html: string }>;
  pptx: (buffer: Uint8Array) => Promise<{ slides: { title?: string; text: string }[] }>;
  xlsx: (buffer: Uint8Array) => Promise<{ sheets: { name: string; rows: string[][] }[] }>;
  html: (raw: string) => { text: string; title?: string };
}

/**
 * Below this, an extraction is treated as failed.
 *
 * A 40-page scanned brochure and a genuinely 30-character text file are
 * indistinguishable by character count alone, but the second is not something
 * anyone uploads to a knowledge base. Erring toward "tell the user something
 * is wrong" beats silently indexing nothing.
 */
const MIN_USEFUL_CHARACTERS = 50;

export async function extractDocument(
  buffer: Uint8Array,
  mimeType: string,
  adapters: ExtractionAdapters,
): Promise<Result<ExtractionResult>> {
  try {
    const result = await extractByType(buffer, mimeType, adapters);
    if (!result.ok) return result;

    const extraction = result.value;

    if (extraction.characterCount < MIN_USEFUL_CHARACTERS) {
      // The most common cause by far, and the message names it directly so the
      // customer knows what to do rather than filing a support ticket.
      return err(
        appError(
          'VALIDATION',
          mimeType === 'application/pdf'
            ? 'We could not read any text from this PDF. It looks like a scan or images — upload a text-based version, or paste the content directly.'
            : 'This file contains almost no readable text. Check that it is not empty or password protected.',
        ),
      );
    }

    return ok(extraction);
  } catch (cause) {
    // Parser libraries throw freely on malformed input. The user gets an
    // actionable message; the detail goes to logs.
    console.error('[extraction] parser threw', { mimeType, cause });
    return err(
      appError(
        'VALIDATION',
        'We could not open this file. It may be corrupted or password protected.',
      ),
    );
  }
}

async function extractByType(
  buffer: Uint8Array,
  mimeType: string,
  adapters: ExtractionAdapters,
): Promise<Result<ExtractionResult>> {
  switch (mimeType) {
    case 'application/pdf': {
      const { pages, info } = await adapters.pdf(buffer);
      return ok(
        buildResult(
          pages.map((content, i) => ({ content, page: i + 1 })),
          {
            pageCount: pages.length,
            ...(typeof info?.Title === 'string' && { title: info.Title }),
            ...(typeof info?.Author === 'string' && { author: info.Author }),
          },
        ),
      );
    }

    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
      // Extracted as HTML rather than plain text so heading structure survives
      // — that structure is what the chunker uses to keep sections apart.
      const { html } = await adapters.docx(buffer);
      const { text, title } = adapters.html(html);
      return ok(buildResult([{ content: text }], title ? { title } : {}));
    }

    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
      const { slides } = await adapters.pptx(buffer);
      return ok(
        buildResult(
          slides.map((slide, i) => ({
            // Slide titles become markdown headings, giving the chunker the
            // same structural signal it gets from a document.
            content: slide.title ? `## ${slide.title}\n\n${slide.text}` : slide.text,
            page: i + 1,
            ...(slide.title && { section: slide.title }),
          })),
          { pageCount: slides.length },
        ),
      );
    }

    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    case 'text/csv': {
      const { sheets } =
        mimeType === 'text/csv'
          ? { sheets: [{ name: 'Sheet1', rows: parseCsv(decodeUtf8(buffer)) }] }
          : await adapters.xlsx(buffer);

      return ok(
        buildResult(
          sheets.map((sheet, i) => ({
            content: `## ${sheet.name}\n\n${tableToText(sheet.rows)}`,
            page: i + 1,
            section: sheet.name,
          })),
          { pageCount: sheets.length },
        ),
      );
    }

    case 'text/html': {
      const { text, title } = adapters.html(decodeUtf8(buffer));
      return ok(buildResult([{ content: text }], title ? { title } : {}));
    }

    case 'text/plain':
    case 'text/markdown':
      return ok(buildResult([{ content: decodeUtf8(buffer) }], {}));

    default:
      return err(
        appError(
          'VALIDATION',
          `We cannot read ${mimeType} files yet. Supported: PDF, Word, PowerPoint, Excel, CSV and plain text.`,
        ),
      );
  }
}

function buildResult(
  pages: ExtractedPage[],
  metadata: ExtractionResult['metadata'],
): ExtractionResult {
  const cleaned = pages
    .map((p) => ({ ...p, content: p.content.trim() }))
    .filter((p) => p.content.length > 0);

  return {
    pages: cleaned,
    characterCount: cleaned.reduce((sum, p) => sum + p.content.length, 0),
    metadata,
  };
}

/**
 * Renders a sheet as pipe-delimited rows with a repeated header.
 *
 * Spreadsheets are the hardest format for retrieval: a bare row of numbers
 * embeds to something meaningless. Repeating the header on every row means a
 * chunk retrieved from the middle of a price list still carries the column
 * names, so "what does the Pro plan cost" can actually match.
 */
function tableToText(rows: string[][]): string {
  if (rows.length === 0) return '';

  const [header, ...body] = rows;
  if (!header) return '';

  const headerLabels = header.map((h) => h.trim()).filter(Boolean);
  if (headerLabels.length === 0 || body.length === 0) {
    return rows.map((r) => r.join(' | ')).join('\n');
  }

  return body
    .filter((row) => row.some((cell) => cell.trim()))
    .map((row) =>
      headerLabels
        .map((label, i) => `${label}: ${(row[i] ?? '').trim()}`)
        .filter((pair) => !pair.endsWith(': '))
        .join(' | '),
    )
    .join('\n');
}

/** Minimal RFC 4180 CSV parser — handles quoted fields and embedded commas. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (field || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function decodeUtf8(buffer: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(buffer);
}

/**
 * Strips HTML to readable text while preserving structure as markdown.
 *
 * Pure-function default used by the crawler; the worker may substitute a
 * DOM-based implementation. Script, style, nav and footer content is removed
 * rather than extracted — a site's navigation menu embedded into every chunk
 * would match every query about anything.
 */
export function htmlToText(html: string): { text: string; title?: string } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);

  const text = html
    .replace(/<(script|style|noscript|svg|iframe)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(nav|footer|header|aside)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level: string, inner: string) => {
      const hashes = '#'.repeat(Math.min(Number(level), 6));
      return `\n\n${hashes} ${stripTags(inner)}\n\n`;
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner: string) => `\n- ${stripTags(inner)}`)
    .replace(/<\/(p|div|tr|section|article|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const title = titleMatch?.[1] ? stripTags(titleMatch[1]).trim() : undefined;
  return title ? { text, title } : { text };
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}
