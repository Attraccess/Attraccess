// Takes a template apart into fixed text and the expressions in it, so the fixed text can move into the device and only
// the expressions stay in the flow. Put together again, the result is the same text.
import type { Template } from './template';
import { parseTemplate } from './template';

export type Part = { text: string } | { expression: string };
export type Parts = readonly Part[];

const isText = (part: Part): part is { text: string } => 'text' in part;
export const isFixed = (parts: Parts): boolean => parts.every(isText);
export const fixedText = (parts: Parts): string => parts.map((part) => (isText(part) ? part.text : '')).join('');

/** Null when only the whole template gives the same text: it has blocks, or text that looks like an expression. */
function split({ program, source, span }: Template): Part[] | null {
  const parts: Part[] = [];
  for (const statement of program.body) {
    if (statement.type === 'CommentStatement') continue;
    if (statement.type === 'MustacheStatement') parts.push({ expression: source.slice(...span(statement)) });
    else if (statement.type === 'ContentStatement') {
      // Already without the line breaks and spaces that `~` and comments remove.
      const text = (statement as hbs.AST.ContentStatement).value;
      if (text !== '') parts.push({ text });
    } else return null;
  }
  return fixedText(parts).includes('{{') ? null : parts;
}

/** Throws a `BrokenTemplateError`. */
export function splitTemplate(source: string): Parts {
  if (source === '') return [];
  if (!source.includes('{{')) return [{ text: source }];
  return split(parseTemplate(source)) ?? [{ expression: source }];
}

/** The parts before and from the first place in the fixed text that `pattern` finds; null when there is none. */
export function splitAt(parts: Parts, pattern: RegExp): { before: Part[]; from: Part[] } | null {
  for (const [index, part] of parts.entries()) {
    const at = isText(part) ? part.text.search(pattern) : -1;
    if (!isText(part) || at < 0) continue;
    const [head, tail] = [part.text.slice(0, at), part.text.slice(at)];
    return {
      before: [...parts.slice(0, index), ...(head === '' ? [] : [{ text: head }])],
      from: [{ text: tail }, ...parts.slice(index + 1)],
    };
  }
  return null;
}
