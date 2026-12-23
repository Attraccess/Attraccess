import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileDocumentation, compileDocumentationWithin, MAX_DOCUMENTATION_BYTES } from './documentation-compiler';
import type { DocumentationBlock } from './documentation-blocks';

const compile = (markdown: string, appUrl: string | null = 'https://shop.example') =>
  compileDocumentation(markdown, { appUrl, untitled: 'Anleitung' });
const blocksOf = (markdown: string): DocumentationBlock[] => compile(markdown).pages.flatMap((page) => page.blocks);

describe('compileDocumentation', () => {
  it('makes chapters of the headings and skips a lone document title', () => {
    const { pages } = compile('# CNC\n\n## Sicherheit\n\nA\n\n### Details\n\nB\n\n## Start\n\nC');
    expect(pages.map(({ title, chapter, part }) => ({ title, chapter, part }))).toEqual([
      { title: 'Sicherheit', chapter: 1, part: 1 },
      { title: 'Start', chapter: 2, part: 1 },
    ]);
    expect(pages[0].blocks).toEqual([
      { t: 'p', r: ['A'] },
      { t: 'h', x: 'Details' },
      { t: 'p', r: ['B'] },
    ]);
  });

  it('keeps the text before the first heading and the text under the document title', () => {
    expect(compile('Vorab\n\n## A\n\na\n\n## B\n\nb').pages.map((page) => page.title)).toEqual(['Anleitung', 'A', 'B']);
    expect(compile('# CNC\n\nVorab\n\n## A\n\na\n\n## B\n\nb').pages.map((page) => page.title)).toEqual([
      'CNC',
      'A',
      'B',
    ]);
  });

  it('gives a document without headings one page without a title', () => {
    expect(compile('Nur Text.').pages).toEqual([
      { title: '', chapter: 1, part: 1, blocks: [{ t: 'p', r: ['Nur Text.'] }], links: [] },
    ]);
  });

  it('keeps bold text, links and line breaks', () => {
    const { pages } = compile(
      'Mit **Luftfahrt** prüfen, siehe [Hersteller](https://m.example/a) oder [hier](/resources/3).',
    );
    expect(pages[0].blocks).toEqual([
      {
        t: 'p',
        r: [
          'Mit ',
          { x: 'Luftfahrt', b: 1 },
          ' prüfen, siehe ',
          { x: 'Hersteller', l: 0 },
          ' oder ',
          { x: 'hier', l: 1 },
          '.',
        ],
      },
    ]);
    expect(pages[0].links).toEqual([
      { url: 'https://m.example/a', title: 'Hersteller' },
      { url: 'https://shop.example/resources/3', title: 'hier' },
    ]);
  });

  it('shows links that lead nowhere as text', () => {
    expect(blocksOf('[a](#x) [b](javascript:alert(1))')).toEqual([{ t: 'p', r: ['a b'] }]);
    expect(compile('[c](/resources/3)', null).pages[0].blocks).toEqual([{ t: 'p', r: ['c'] }]);
  });

  it('keeps numbers, nesting and tasks of lists', () => {
    expect(blocksOf('3. Opferplatte\n   - vier Pratzen\n4. Absaugung\n\n   Immer.\n\n- [x] fertig')).toEqual([
      { t: 'li', d: 0, m: '3.', r: ['Opferplatte'] },
      { t: 'li', d: 1, m: '', r: ['vier Pratzen'] },
      { t: 'li', d: 0, m: '4.', r: ['Absaugung'] },
      { t: 'li', d: 0, r: ['Immer.'] },
      { t: 'li', d: 0, m: '[x]', r: ['fertig'] },
    ]);
  });

  it('turns a quote into one box with its list', () => {
    expect(blocksOf('> Not-Aus **rechts**\n>\n> - Pult')).toEqual([
      { t: 'q', r: ['Not-Aus ', { x: 'rechts', b: 1 }, '\n- Pult'] },
    ]);
  });

  it('keeps the lines of code', () => {
    expect(blocksOf('```\nG21\n  G90 &amp;\n```')).toEqual([{ t: 'c', x: 'G21\n  G90 &amp;' }]);
    expect(blocksOf('- Start\n\n      G21\n\n- Ende')).toContainEqual({ t: 'c', x: 'G21' });
  });

  it('keeps tables of up to four columns and makes blocks of wider ones', () => {
    expect(blocksOf('|a|b|\n|-|-|\n|1|**2**|')).toEqual([
      {
        t: 't',
        rows: [
          ['a', 'b'],
          ['1', '2'],
        ],
      },
    ]);
    expect(blocksOf('|a|b|c|d|e|\n|-|-|-|-|-|\n|1|2||4|5|')).toEqual([
      {
        t: 'g',
        rows: [
          ['a', '1'],
          ['b', '2'],
          ['d', '4'],
          ['e', '5'],
        ],
      },
    ]);
  });

  it('pulls pictures out of the text and knows those the reader cannot show', () => {
    const { pages, images } = compile(
      'Vor ![Taster](https://img.example/a.png) nach\n\n![Plan](https://img.example/a.svg) ![Intern](/a.png)\n\n![x](https://img.example/a.png)',
    );
    expect(pages[0].blocks).toEqual([
      { t: 'p', r: ['Vor'] },
      { t: 'i', n: 0, a: 'Taster' },
      { t: 'p', r: ['nach'] },
      { t: 'x', a: 'Plan' },
      { t: 'x', a: 'Intern' },
      { t: 'i', n: 0, a: 'x' },
    ]);
    expect(images).toEqual(['https://img.example/a.png']);
  });

  it('replaces symbols without a glyph and drops emoji and HTML', () => {
    expect(blocksOf('⚠️ Ø &lt; 5 → „gut“ 👷🏽 ≥ 3 µm<br>neu <span>rot</span>\n\n<div>weg</div>')).toEqual([
      { t: 'p', r: ['Ø < 5 -> "gut" >= 3 µm\nneu rot'] },
    ]);
  });

  it('splits long text and long chapters without losing any', () => {
    const sentence = 'Dies ist ein Satz mit einigen Worten. ';
    const { pages } = compile(`## Lang\n\n${sentence.repeat(400)}\n\n## Kurz\n\nEnde`);
    expect(pages.length).toBeGreaterThan(2);
    expect(pages.filter((page) => page.chapter === 1).map((page) => page.part)).toEqual(
      pages.filter((page) => page.chapter === 1).map((_page, index) => index + 1),
    );
    const text = pages
      .filter((page) => page.chapter === 1)
      .flatMap((page) => page.blocks.flatMap((block) => ('r' in block ? block.r : [])))
      .join(' ');
    expect(text.match(/Dies ist ein Satz mit einigen Worten\./g)).toHaveLength(400);
  });

  it('cuts a very long document between paragraphs', () => {
    const { truncated, pages } = compile(`${'Ein Absatz mit Umlaut ä.\n\n'.repeat(4000)}`);
    expect(truncated).toBe(true);
    const last = pages[pages.length - 1].blocks;
    expect(last[last.length - 1]).toEqual({ t: 'p', r: ['Ein Absatz mit Umlaut ä.'] });
    expect(compile('x'.repeat(MAX_DOCUMENTATION_BYTES)).truncated).toBe(false);
  });

  it('survives an empty document and one long word', () => {
    expect(compile('').pages).toEqual([]);
    expect(compile('ä'.repeat(MAX_DOCUMENTATION_BYTES)).truncated).toBe(true);
  });

  // The reader's own tests draw documentation.json, so both sides agree on the format.
  it('makes exactly what the reader tests draw', () => {
    const fixtures = join(__dirname, '../../../../../../attractap/desktop/tests/reader/fixtures');
    const markdown = readFileSync(join(fixtures, 'documentation.md'), 'utf8');
    const drawn = JSON.parse(readFileSync(join(fixtures, 'documentation.json'), 'utf8'));
    expect(compileDocumentation(markdown, { appUrl: 'https://werkstatt.example.org', untitled: 'Info' })).toEqual(
      drawn,
    );
  });

  describe('text made to be too much', () => {
    it('gives up on text that takes longer than allowed', () => {
      const start = Date.now();
      const options = { appUrl: null, untitled: 'Info' };
      // The parser needs many seconds for this, far more than it gets here.
      expect(compileDocumentationWithin(50, '*a _'.repeat(15_000), options)).toBeNull();
      expect(Date.now() - start).toBeLessThan(5_000);
      expect(compileDocumentationWithin(5_000, '# A', options)?.pages).toHaveLength(1);
    });

    const largest = (markdown: string) =>
      Math.max(...compile(markdown).pages.map((page) => Buffer.byteLength(JSON.stringify(page))));
    const cells = (markdown: string) =>
      Math.max(
        ...blocksOf(markdown).map((block) => (block.t === 't' || block.t === 'g' ? block.rows.flat().length : 0)),
      );

    it('limits the list of pages', () => {
      const { pages, truncated } = compile('## Kapitel\n\nText\n\n'.repeat(1_000));
      expect(pages).toHaveLength(150);
      expect(truncated).toBe(true);
    });

    it('divides a row of thousands of columns', () => {
      const row = (cell: string) => `|${`${cell}|`.repeat(3_000)}\n`;
      expect(cells(row('a') + row('-') + row('b'))).toBeLessThanOrEqual(48);
    });

    it('divides a table with long cells by its text and shortens a cell longer than a page', () => {
      const table = `|A|B|\n|-|-|\n${`|${'x'.repeat(500)}|${'y'.repeat(500)}|\n`.repeat(12)}`;
      expect(largest(table)).toBeLessThan(8_000);
      expect(blocksOf(`|A|\n|-|\n|${'x'.repeat(50_000)}|`)).toEqual([
        { t: 't', rows: [['A'], [`${'x'.repeat(600)}...`]] },
      ]);
    });

    it('gives up on quotes in each other thousands of times', () => {
      expect(
        compileDocumentationWithin(10_000, '>'.repeat(20_000) + ' a', { appUrl: null, untitled: 'Info' }),
      ).toBeNull();
    });

    it('continues a long line of code and keeps the columns of a wide table without rows', () => {
      const line = `${'x'.repeat(1_500)}end`;
      const code = blocksOf(`\`\`\`\n${line}\n\`\`\``).map((block) => (block.t === 'c' ? block.x : ''));
      expect(code.length).toBeGreaterThan(1);
      expect(code.join('')).toBe(line);
      expect(blocksOf('|A|B|C|D|E|\n|-|-|-|-|-|')).toEqual([{ t: 'p', r: [{ x: 'A · B · C · D · E', b: 1 }] }]);
    });

    it('divides a paragraph of links', () => {
      const links = Array.from({ length: 2_000 }, (_, index) => `[a](/${index})`).join('');
      expect(largest(links)).toBeLessThan(16_000);
    });
  });

  it('starts a list at zero like the web', () => {
    expect(blocksOf('0. A\n1. B')).toMatchObject([{ m: '0.' }, { m: '1.' }]);
  });
});
