import { lexer, type Token, type Tokens } from 'marked';
import { runInNewContext } from 'vm';
import {
  MAX_TABLE_COLUMNS,
  type CompiledDocumentation,
  type DocumentationBlock,
  type DocumentationLink,
  type DocumentationPage,
  type DocumentationRun,
} from './documentation-blocks';
import { decodeEntities, readerText } from './reader-text';

/** The reader shows about this much of a document (UTF-8 bytes of Markdown); the rest stays on the web. */
export const MAX_DOCUMENTATION_BYTES = 60 * 1024;
/** A page is drawn at once from a small object pool, so a long chapter is continued on another page. */
const MAX_PAGE_TEXT = 6_000;
const MAX_PAGE_OBJECTS = 160;
/** Text longer than this is split, so the reader never lays out one huge label while scrolling. */
const MAX_PARAGRAPH_TEXT = 900;
const MAX_CODE_LINES = 24;
const MAX_TABLE_ROWS = 12;
const MAX_TABLE_TEXT = 3_000;
const MAX_CELL_TEXT = 600;
/** Label and value pairs of one row of a wide table in one block. */
const MAX_FIELDS = 24;
/** Pieces of bold or linked text in one paragraph. */
const MAX_RUNS = 40;
/** The reader gets the whole list of pages in one message and keeps it. */
const MAX_PAGES = 150;
const MAX_LINK_LENGTH = 2_000;
const MAX_LIST_DEPTH = 4;
const MAX_TITLE_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 200;

interface Chapter {
  title: string;
  blocks: LinkedBlock[];
}

/** Links are numbered per page, so a block keeps its own until the pages are cut. */
type LinkedRun = { x: string; b?: 1; link?: DocumentationLink };
type LinkedBlock =
  | (Extract<DocumentationBlock, { t: 'h' | 'c' | 't' | 'g' | 'i' | 'x' }> & { runs?: undefined })
  | { t: 'p' | 'q'; runs: LinkedRun[] }
  | { t: 'li'; d: number; m?: string; runs: LinkedRun[] };

export interface DocumentationCompilerOptions {
  /** Public address of this Attraccess; links without a host point there. Without it they are plain text. */
  appUrl: string | null;
  /** Title of text before the first heading. */
  untitled: string;
}

/**
 * {@link compileDocumentation}, given up after `timeoutMs`. A Markdown parser can backtrack for a very long time on a
 * few KB of crafted text, and nothing else runs meanwhile. Null when the text is too much.
 */
export function compileDocumentationWithin(
  timeoutMs: number,
  markdown: string,
  options: DocumentationCompilerOptions,
): CompiledDocumentation | null {
  try {
    return runInNewContext(
      'compile()',
      { compile: () => compileDocumentation(markdown, options) },
      { timeout: timeoutMs },
    );
  } catch (error) {
    // RangeError: quotes or lists in each other thousands of times.
    const { code, name } = error as NodeJS.ErrnoException;
    if (code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' || name === 'RangeError') return null;
    throw error;
  }
}

/** Turns a machine's Markdown into chapters a reader can draw. */
export function compileDocumentation(markdown: string, options: DocumentationCompilerOptions): CompiledDocumentation {
  const { text, truncated } = cutToLimit(markdown);
  const builder = new ChapterBuilder(options);
  const chapters = builder.build(lexer(text, { gfm: true }));
  const pages = chapters.flatMap((chapter, index) => toPages(chapter, index + 1));
  return {
    pages: pages.slice(0, MAX_PAGES),
    images: builder.images,
    truncated: truncated || pages.length > MAX_PAGES,
  };
}

/** Cuts between paragraphs, so no sentence, list or table row ends in the middle. */
function cutToLimit(markdown: string): { text: string; truncated: boolean } {
  const bytes = Buffer.from(markdown, 'utf8');
  if (bytes.length <= MAX_DOCUMENTATION_BYTES) return { text: markdown, truncated: false };
  const head = bytes.subarray(0, MAX_DOCUMENTATION_BYTES).toString('utf8').replace(/\r\n/g, '\n');
  const half = head.length / 2;
  const cut = ['\n\n', '\n', ' '].map((separator) => head.lastIndexOf(separator)).find((index) => index > half);
  // Without any space the last character may be half of one.
  return { text: head.slice(0, cut ?? head.length - 1), truncated: true };
}

/** The headings that start a chapter: the highest level used more than once, so a lone document title is none. */
function chapterDepth(headings: Tokens.Heading[]): number {
  const depths = headings.map((heading) => heading.depth);
  const repeated = depths.filter((depth, index) => depths.indexOf(depth) !== index);
  return repeated.length ? Math.min(...repeated) : Math.min(...depths);
}

class ChapterBuilder {
  readonly images: string[] = [];

  constructor(private readonly options: DocumentationCompilerOptions) {}

  build(tokens: Token[]): Chapter[] {
    const headings = tokens.filter((token): token is Tokens.Heading => token.type === 'heading');
    const depth = headings.length ? chapterDepth(headings) : 0;
    const chapters: (Chapter & { isTitle: boolean })[] = [];
    for (const token of tokens) {
      if (token.type === 'heading' && (token as Tokens.Heading).depth <= depth) {
        const title = this.plain((token as Tokens.Heading).tokens).slice(0, MAX_TITLE_LENGTH);
        chapters.push({
          title: title || this.options.untitled,
          blocks: [],
          isTitle: (token as Tokens.Heading).depth < depth,
        });
        continue;
      }
      const blocks = this.blocks([token], 0);
      if (!blocks.length) continue;
      // Text before the first heading; a document without headings is one page without a title.
      if (!chapters.length) {
        chapters.push({ title: headings.length ? this.options.untitled : '', blocks: [], isTitle: false });
      }
      chapters[chapters.length - 1].blocks.push(...blocks);
    }
    // A document title with no text of its own is not worth a chapter.
    const kept = chapters.filter((chapter) => chapter.blocks.length || !chapter.isTitle);
    return kept.length ? kept : chapters;
  }

  private blocks(tokens: Token[], depth: number): LinkedBlock[] {
    return tokens.flatMap((token): LinkedBlock[] => {
      switch (token.type) {
        case 'heading': {
          const x = this.plain(token.tokens ?? []);
          return x ? [{ t: 'h', x }] : [];
        }
        case 'paragraph':
        case 'text':
          return this.paragraph(token.tokens ?? [token], (runs) => ({ t: 'p', runs }));
        case 'list':
          return this.list(token as Tokens.List, depth);
        case 'blockquote':
          return this.quote((token as Tokens.Blockquote).tokens);
        case 'code':
          return this.code(token as Tokens.Code);
        case 'table':
          return this.table(token as Tokens.Table);
        // Rules, blank lines, link definitions and embedded HTML have nothing to show.
        default:
          return [];
      }
    });
  }

  /** In a list item, marked keeps the blank lines that follow indented code. */
  private code({ text, codeBlockStyle }: Tokens.Code): LinkedBlock[] {
    return codeBlocks(readerText(codeBlockStyle === 'indented' ? text.replace(/\n+$/, '') : text));
  }

  private list(list: Tokens.List, depth: number): LinkedBlock[] {
    const d = Math.min(depth, MAX_LIST_DEPTH - 1);
    const first = list.start === '' ? 1 : Number(list.start);
    return list.items.flatMap((item, index) => {
      let marker: string | undefined = list.ordered ? `${first + index}.` : '';
      if (item.task) marker = item.checked ? '[x]' : '[ ]';
      const blocks = item.tokens.flatMap((token): LinkedBlock[] => {
        if (token.type !== 'text' && token.type !== 'paragraph') return this.blocks([token], depth + 1);
        return this.paragraph(token.tokens ?? [token], (runs) => {
          const m = marker;
          marker = undefined;
          return { t: 'li', d, ...(m === undefined ? {} : { m }), runs };
        });
      });
      return blocks;
    });
  }

  /** A quote is one box of text; lists in it keep their markers, pictures and tables follow it. */
  private quote(tokens: Token[]): LinkedBlock[] {
    const runs: LinkedRun[] = [];
    const others: LinkedBlock[] = [];
    for (const block of this.blocks(tokens, 0)) {
      let lines: LinkedRun[];
      if (block.runs) {
        lines = block.t === 'li' ? [{ x: `${'  '.repeat(block.d)}${block.m || '-'} ` }, ...block.runs] : block.runs;
      } else if (block.t === 'h') lines = [{ x: block.x, b: 1 }];
      else if (block.t === 'c') lines = [{ x: block.x }];
      else {
        others.push(block);
        continue;
      }
      runs.push(...(runs.length ? [{ x: '\n' }] : []), ...lines);
    }
    return [...splitRuns(mergeRuns(runs)).map((part): LinkedBlock => ({ t: 'q', runs: part })), ...others];
  }

  private table(table: Tokens.Table): LinkedBlock[] {
    const cell = (entry: Tokens.TableCell) => shorten(this.plain(entry.tokens), MAX_CELL_TEXT);
    const head = table.header.map(cell);
    const rows = table.rows.map((row) => row.map(cell));
    if (head.length > MAX_TABLE_COLUMNS) {
      if (!rows.length)
        return splitRuns([{ x: head.filter(Boolean).join(' · '), b: 1 }]).map((runs) => ({ t: 'p', runs }));
      return rows.flatMap((row) => {
        const fields = row.flatMap((value, index): [string, string][] => (value ? [[head[index] ?? '', value]] : []));
        return inParts(fields, MAX_FIELDS).map((part): LinkedBlock => ({ t: 'g', rows: part }));
      });
    }
    if (!rows.length) return [{ t: 't', rows: [head] }];
    return inParts(rows, MAX_TABLE_ROWS).map((part): LinkedBlock => ({ t: 't', rows: [head, ...part] }));
  }

  /** Text with its pictures pulled out between the lines. */
  private paragraph(tokens: Token[], make: (runs: LinkedRun[]) => LinkedBlock): LinkedBlock[] {
    const blocks: LinkedBlock[] = [];
    let runs: LinkedRun[] = [];
    const flush = () => {
      for (const part of splitRuns(mergeRuns(runs))) blocks.push(make(part));
      runs = [];
    };
    this.inline(tokens, {}, (piece) => {
      if ('image' in piece) {
        flush();
        blocks.push(this.image(piece.image));
      } else runs.push(piece);
    });
    flush();
    return blocks;
  }

  private image(image: Tokens.Image): LinkedBlock {
    const a = this.clean(image.text || image.title || '').slice(0, MAX_DESCRIPTION_LENGTH);
    const url = loadableImageUrl(image.href);
    if (!url) return { t: 'x', a };
    const known = this.images.indexOf(url);
    return { t: 'i', n: known >= 0 ? known : this.images.push(url) - 1, a };
  }

  private inline(
    tokens: Token[],
    style: Omit<LinkedRun, 'x'>,
    emit: (piece: LinkedRun | { image: Tokens.Image }) => void,
  ): void {
    for (const token of tokens) {
      switch (token.type) {
        case 'image':
          emit({ image: token as Tokens.Image });
          break;
        case 'br':
          emit({ ...style, x: '\n' });
          break;
        case 'html':
          if (/^<br\s*\/?>$/i.test(token.raw.trim())) emit({ ...style, x: '\n' });
          break;
        case 'codespan':
          emit({ ...style, x: readerText((token as Tokens.Codespan).text) });
          break;
        case 'strong':
          this.inline(token.tokens ?? [], { ...style, b: 1 }, emit);
          break;
        case 'link': {
          const url = this.linkUrl((token as Tokens.Link).href);
          const link = url ? { url, title: this.plain(token.tokens ?? []).slice(0, MAX_TITLE_LENGTH) } : undefined;
          this.inline(token.tokens ?? [], link ? { ...style, link } : style, emit);
          break;
        }
        default:
          if (token.type !== 'escape' && 'tokens' in token && token.tokens) this.inline(token.tokens, style, emit);
          // A line break in the source is a space.
          else emit({ ...style, x: readerText(decodeEntities(textOf(token))).replace(/\s+/g, ' ') });
      }
    }
  }

  private plain(tokens: Token[]): string {
    let text = '';
    this.inline(tokens, {}, (piece) => {
      text += 'image' in piece ? this.clean(piece.image.text) : piece.x;
    });
    return text.replace(/\s+/g, ' ').trim();
  }

  private clean(text: string): string {
    return readerText(decodeEntities(text)).replace(/\s+/g, ' ').trim();
  }

  private linkUrl(href: string): string | null {
    if (!href || href.startsWith('#')) return null;
    try {
      const url = this.options.appUrl ? new URL(href, `${this.options.appUrl}/`) : new URL(href);
      const address = url.toString();
      return ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) && address.length <= MAX_LINK_LENGTH
        ? address
        : null;
    } catch {
      return null;
    }
  }
}

const shorten = (text: string, length: number): string =>
  text.length > length ? `${text.slice(0, length).trimEnd()}...` : text;

/** Rows of a table in pieces of at most `maxRows` and about {@link MAX_TABLE_TEXT}: a block is never split later. */
function inParts<T extends string[]>(rows: T[], maxRows: number): T[][] {
  const parts: T[][] = [];
  let length = 0;
  for (const row of rows) {
    const text = row.reduce((sum, cell) => sum + cell.length, 0);
    if (!parts.length || parts[parts.length - 1].length >= maxRows || length + text > MAX_TABLE_TEXT) {
      parts.push([]);
      length = 0;
    }
    parts[parts.length - 1].push(row);
    length += text;
  }
  return parts;
}

const textOf = (token: Token): string => ('text' in token && typeof token.text === 'string' ? token.text : '');

/** Absolute web addresses that are not obviously a vector picture. Where they lead is checked when they are loaded. */
function loadableImageUrl(href: string): string | null {
  try {
    const url = new URL(href);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return /\.svgz?$/i.test(url.pathname) ? null : url.toString();
  } catch {
    return null;
  }
}

/** A line longer than a block goes on in the next one. */
function codeLine(line: string): string[] {
  const parts: string[] = [];
  for (let at = 0; at === 0 || at < line.length; at += MAX_PARAGRAPH_TEXT)
    parts.push(line.slice(at, at + MAX_PARAGRAPH_TEXT));
  return parts;
}

function codeBlocks(code: string): LinkedBlock[] {
  const lines = code.split('\n').flatMap(codeLine);
  const blocks: LinkedBlock[] = [];
  let part: string[] = [];
  let length = 0;
  const flush = () => {
    if (part.some((line) => line.trim())) blocks.push({ t: 'c', x: part.join('\n') });
    part = [];
    length = 0;
  };
  for (const line of lines) {
    if (part.length >= MAX_CODE_LINES || length + line.length > MAX_PARAGRAPH_TEXT) flush();
    part.push(line);
    length += line.length;
  }
  flush();
  return blocks;
}

function mergeRuns(runs: LinkedRun[]): LinkedRun[] {
  const merged: LinkedRun[] = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (last && last.b === run.b && last.link === run.link) last.x += run.x;
    else if (run.x) merged.push({ ...run });
  }
  if (merged.length) {
    merged[0].x = merged[0].x.trimStart();
    merged[merged.length - 1].x = merged[merged.length - 1].x.trimEnd();
  }
  return merged.filter((run) => run.x);
}

/** Cuts long text at a sentence or a space. Nothing is returned for text without any visible character. */
function splitRuns(runs: LinkedRun[]): LinkedRun[][] {
  const parts: LinkedRun[][] = [];
  let part: LinkedRun[] = [];
  let length = 0;
  const flush = () => {
    if (part.some((run) => run.x.trim())) parts.push(part);
    part = [];
    length = 0;
  };
  for (const run of runs) {
    if (part.length >= MAX_RUNS) flush();
    let rest = run.x;
    while (length + rest.length > MAX_PARAGRAPH_TEXT) {
      const room = MAX_PARAGRAPH_TEXT - length;
      const head = rest.slice(0, room);
      const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('\n'));
      let cut = sentence > room / 2 ? sentence + 1 : head.lastIndexOf(' ');
      if (cut <= 0) cut = length ? 0 : room;
      if (cut) part.push({ ...run, x: rest.slice(0, cut).trimEnd() });
      rest = rest.slice(cut).trimStart();
      flush();
    }
    if (rest) part.push({ ...run, x: rest });
    length += rest.length;
  }
  flush();
  return parts;
}

function weightOf(block: LinkedBlock): { text: number; objects: number } {
  if (block.t === 't' || block.t === 'g') {
    const cells = block.rows.flat();
    return { text: cells.reduce((sum, cell) => sum + cell.length, 0), objects: cells.length + 1 };
  }
  if (block.t === 'i' || block.t === 'x') return { text: block.a.length, objects: 4 };
  if (block.t === 'h' || block.t === 'c') return { text: block.x.length, objects: 4 };
  return {
    text: block.runs.reduce((sum, run) => sum + run.x.length, 0),
    objects: (block.t === 'li' ? 3 : 2) + block.runs.length,
  };
}

function toPages(chapter: Chapter, number: number): DocumentationPage[] {
  const parts: LinkedBlock[][] = [[]];
  let text = 0;
  let objects = 0;
  for (const block of chapter.blocks) {
    const weight = weightOf(block);
    const current = parts[parts.length - 1];
    if (current.length && (text + weight.text > MAX_PAGE_TEXT || objects + weight.objects > MAX_PAGE_OBJECTS)) {
      // A heading stays with what follows it.
      const orphan = current.length > 1 && current[current.length - 1].t === 'h' ? [current.pop() as LinkedBlock] : [];
      parts.push([...orphan]);
      text = objects = 0;
    }
    parts[parts.length - 1].push(block);
    text += weight.text;
    objects += weight.objects;
  }
  return parts.map((blocks, index) => numberLinks(blocks, { title: chapter.title, chapter: number, part: index + 1 }));
}

function numberLinks(
  blocks: LinkedBlock[],
  page: Pick<DocumentationPage, 'title' | 'chapter' | 'part'>,
): DocumentationPage {
  const links: DocumentationLink[] = [];
  const toRun = ({ x, b, link }: LinkedRun): DocumentationRun => {
    if (!b && !link) return x;
    if (!link) return { x, b };
    let l = links.findIndex((known) => known.url === link.url && known.title === link.title);
    if (l < 0) l = links.push(link) - 1;
    return { x, ...(b ? { b } : {}), l };
  };
  return {
    ...page,
    blocks: blocks.map((block): DocumentationBlock => {
      if (!block.runs) return block as DocumentationBlock;
      const { runs, ...rest } = block;
      return { ...rest, r: runs.map(toRun) } as DocumentationBlock;
    }),
    links,
  };
}
