/**
 * The documentation as a reader gets it (GET_DOCUMENTATION): the server parses the Markdown, the reader only draws
 * blocks. Short keys, because a page of a long document is sent in one message.
 */

/** A piece of text; a plain string unless it is bold (`b`) or a link (`l`, index into the page's links). */
export type DocumentationRun = string | { x: string; b?: 1; l?: number };

export type DocumentationBlock =
  /** Heading inside a chapter. */
  | { t: 'h'; x: string }
  | { t: 'p'; r: DocumentationRun[] }
  /** List item: `d` nesting depth from 0, `m` its marker ("3.", "[x]"), empty for a bullet, absent for a continuation. */
  | { t: 'li'; d: number; m?: string; r: DocumentationRun[] }
  /** Quote, shown as a highlighted box. */
  | { t: 'q'; r: DocumentationRun[] }
  | { t: 'c'; x: string }
  /** Table of up to four columns; the first row is its head. */
  | { t: 't'; rows: string[][] }
  /** One row of a wider table, as label and value pairs. */
  | { t: 'g'; rows: [string, string][] }
  /** Picture `n` of the document with its description; `w` and `h` once the server knows its size. */
  | { t: 'i'; n: number; a: string; w?: number; h?: number }
  /** A picture the reader cannot show at all. */
  | { t: 'x'; a: string };

export interface DocumentationLink {
  url: string;
  title: string;
}

export interface DocumentationPage {
  title: string;
  /** Chapter number from 1; a long chapter continues on further pages with the same number. */
  chapter: number;
  /** 1 for the first page of a chapter. */
  part: number;
  blocks: DocumentationBlock[];
  links: DocumentationLink[];
}

export interface CompiledDocumentation {
  pages: DocumentationPage[];
  /** Addresses of the pictures, by the `n` of their blocks. */
  images: string[];
  /** The document was longer than the reader takes; the rest is on the web only. */
  truncated: boolean;
}

export const MAX_TABLE_COLUMNS = 4;
