import pdf from 'pdf-parse';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import { htmlToText, type ExtractionAdapters } from '@arvo/core';

/**
 * Real parser bindings for the extraction interfaces `packages/core` declares.
 *
 * `core` stays dependency-free by design (architecture doc, packages/core
 * README) — these libraries live only here, in the one place that actually
 * needs to parse a file.
 */
export const extractionAdapters: ExtractionAdapters = {
  async pdf(buffer) {
    const result = await pdf(Buffer.from(buffer));

    // pdf-parse returns one text blob, not per-page. Splitting on form-feed
    // (\f) is what the library uses internally to separate pages — without
    // this every PDF becomes a single "page 1", which breaks page citations
    // in the document detail screen and in AI-cited answers.
    const pages = result.text.split('\f').map((p) => p.trim());

    return {
      pages: pages.length > 0 ? pages : [result.text],
      info: (result.info as Record<string, unknown>) ?? {},
    };
  },

  async docx(buffer) {
    // mammoth converts to HTML (not plain text) specifically so heading tags
    // survive — the chunker uses them to keep topics apart, per
    // packages/core/src/knowledge/chunking.ts.
    const result = await mammoth.convertToHtml({ buffer: Buffer.from(buffer) });
    return { html: result.value };
  },

  async pptx(buffer) {
    // No mainstream Node library extracts PPTX cleanly with slide structure,
    // so slides are read directly from the OOXML: a .pptx is a zip of
    // slideN.xml files, each holding <a:t> text runs and a title placeholder.
    const zip = await JSZip.loadAsync(buffer);
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });

    const slideFiles = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) => slideNumber(a) - slideNumber(b));

    const slides = await Promise.all(
      slideFiles.map(async (name) => {
        const xml = await zip.files[name]!.async('string');
        return parseSlideXml(xml, parser);
      }),
    );

    return { slides };
  },

  // XLSX.read is synchronous; the interface is async because the other
  // adapters need to be (pdf/docx/pptx all await parsing), and adapters are
  // called uniformly by extractDocument.
  // eslint-disable-next-line @typescript-eslint/require-await
  async xlsx(buffer) {
    const workbook = XLSX.read(Buffer.from(buffer), { type: 'buffer' });

    const sheets = workbook.SheetNames.map((name) => {
      const sheet = workbook.Sheets[name];
      const rows: string[][] = sheet
        ? XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, blankrows: false })
        : [];

      return { name, rows: rows.map((row) => row.map((cell) => String(cell ?? ''))) };
    });

    return { sheets };
  },

  html: htmlToText,
};

function slideNumber(path: string): number {
  const match = /slide(\d+)\.xml$/.exec(path);
  return match?.[1] ? Number(match[1]) : 0;
}

/**
 * Extracts title and body text from a slide's XML.
 *
 * PowerPoint marks the title placeholder with `<p:ph type="title">` (or
 * "ctrTitle" for a title slide); everything else is body text. Slide
 * structure varies enough between PowerPoint versions that a full schema-
 * aware parse is not worth it — this walks the tree looking for text runs and
 * treats the first placeholder-marked shape as the title.
 */
function parseSlideXml(
  xml: string,
  parser: XMLParser,
): { title?: string; text: string } {
  let title: string | undefined;
  const bodyLines: string[] = [];

  try {
    const doc: unknown = parser.parse(xml);
    const shapes = findAll(doc, 'p:sp');

    for (const shape of shapes) {
      const isTitle = hasTitlePlaceholder(shape);
      const text = collectTextRuns(shape).join(' ').trim();
      if (!text) continue;

      if (isTitle && !title) {
        title = text;
      } else {
        bodyLines.push(text);
      }
    }
  } catch {
    // Malformed slide XML is rare but not worth failing the whole deck over;
    // an empty slide is filtered out downstream by extractDocument's
    // minimum-character check.
  }

  return title !== undefined
    ? { title, text: bodyLines.join('\n') }
    : { text: bodyLines.join('\n') };
}

function hasTitlePlaceholder(node: unknown): boolean {
  const ph = findAll(node, 'p:ph');
  return ph.some((p) => {
    const type = getAttr(p, '@_type');
    return type === 'title' || type === 'ctrTitle';
  });
}

function collectTextRuns(node: unknown): string[] {
  return findAll(node, 'a:t').map((t) => (typeof t === 'string' ? t : extractText(t)));
}

function extractText(node: unknown): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'object' && node !== null && '#text' in node) {
    return String(node['#text']);
  }
  return '';
}

function getAttr(node: unknown, key: string): unknown {
  if (typeof node !== 'object' || node === null) return undefined;
  return (node as Record<string, unknown>)[key];
}

/** Recursively finds every node under a given tag name, at any depth. */
function findAll(node: unknown, tag: string): unknown[] {
  const results: unknown[] = [];

  function walk(value: unknown): void {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (typeof value !== 'object' || value === null) return;

    const record = value as Record<string, unknown>;
    if (tag in record) {
      const match: unknown = record[tag];
      if (Array.isArray(match)) results.push(...(match as unknown[]));
      else results.push(match);
    }
    for (const key of Object.keys(record)) {
      if (key !== tag) walk(record[key]);
    }
  }

  walk(node);
  return results;
}
