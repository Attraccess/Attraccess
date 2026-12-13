// Templates of the old flows, read with the parser that also runs them. Places are offsets in the text, so everything
// that is not replaced stays as it was written.
import Handlebars from 'handlebars';

export class BrokenTemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrokenTemplateError';
  }
}

export interface Template {
  source: string;
  program: hbs.AST.Program;
  /** Start and end of a part of the template in its text. */
  span(node: hbs.AST.Node): [start: number, end: number];
}

/** The offset each line starts at, with the line ends the parser counts. */
function lineStarts(source: string): number[] {
  const starts = [0];
  for (const { 0: end, index } of source.matchAll(/\r\n?|\n/g)) starts.push(index + end.length);
  return starts;
}

/** A parse error quotes the template between its first and last line; the quote can cut through a login. */
const withoutExcerpt = (message: string): string =>
  [...new Set([message.split('\n')[0], message.split('\n').at(-1)])].join(' ');

export function parseTemplate(source: string): Template {
  let program: hbs.AST.Program;
  try {
    program = Handlebars.parse(source);
    Handlebars.precompile(source);
  } catch (error) {
    throw new BrokenTemplateError(withoutExcerpt(error instanceof Error ? error.message : String(error)));
  }
  const starts = lineStarts(source);
  return {
    source,
    program,
    span: ({ loc }) => [starts[loc.start.line - 1] + loc.start.column, starts[loc.end.line - 1] + loc.end.column],
  };
}

export interface Edit {
  start: number;
  end: number;
  text: string;
}

export function applyEdits(source: string, edits: readonly Edit[]): string {
  return [...edits]
    .sort((a, b) => b.start - a.start)
    .reduce((text, { start, end, text: replacement }) => text.slice(0, start) + replacement + text.slice(end), source);
}
