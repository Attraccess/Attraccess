// Finds every use of the flow's data in a template: which name it reads, and how to make it read another place.
import type { Place } from './data-shape';
import { BrokenTemplateError, parseTemplate, type Edit, type Template } from './template';

export interface DataUse {
  /** The root name; null for the data as a whole. */
  name: string | null;
  /** The expression as it is written. */
  expression: string;
  /** The template finds out only while it runs what this reads. */
  dynamic: boolean;
  /** The changes that read `place` instead, with the label of its producer; null when there is no way to. */
  edits(place: Place, label: string): Edit[] | null;
}

/** What a block changes the context to: the flow's data, something else, or what only a run knows. */
type Context = 'root' | 'other' | 'unknown';
interface Scope {
  /** The innermost last. */
  contexts: readonly Context[];
  blockParams: readonly string[];
}

const ITERATORS = new Set(['each', 'with']);
const CONDITIONS = new Set(['if', 'unless']);
const HELPERS = new Set([
  ...['if', 'unless', 'each', 'with', 'lookup', 'log', 'helperMissing', 'blockHelperMissing'],
  ...['json', 'add', 'subtract', 'multiply', 'divide', 'render', 'mapValue', 'scaleDecimal'],
]);
/** Without arguments they read the field of their own name. */
const FIELD_HELPERS = new Set(['add', 'subtract', 'multiply', 'divide', 'render', 'mapValue', 'scaleDecimal']);

/** The steps to the context, then the first name. */
const PATH_START = /^((?:\.\.\/|\.\/|this[./]|@root[./])*)(\[[^\]]*\]|[^\s./]+)/;
const CLOSE_TAG = /(\{\{~?\s*\/\s*)([^}~]+?)(\s*~?\}\})$/;

type Path = hbs.AST.PathExpression;
type Call = hbs.AST.MustacheStatement | hbs.AST.BlockStatement | hbs.AST.SubExpression;

const isPath = (node: hbs.AST.Node | undefined): node is Path => node?.type === 'PathExpression';
const isScoped = ({ original }: Path): boolean => /^\.|this\b/.test(original);
const isSimple = (path: Path): boolean => path.parts.length === 1 && !isScoped(path) && !path.depth && !path.data;

/** `label.data` and, unless the data itself is meant, the name in it. */
const readPath = (place: Place, label: string, name: string): string | null => {
  if (place.kind === 'at') return place.whole ? `${label}.data` : `${label}.data.${name}`;
  return place.kind === 'hidden' ? `${label}.data.${name}` : null;
};

class UseFinder {
  readonly uses: DataUse[] = [];

  constructor(
    private readonly template: Template,
    private readonly shift = 0,
  ) {}

  private text(node: hbs.AST.Node): string {
    return this.template.source.slice(...this.template.span(node));
  }

  private at(node: hbs.AST.Node, text: string): Edit {
    const [start, end] = this.template.span(node);
    return { start: start + this.shift, end: end + this.shift, text };
  }

  private add(use: Omit<DataUse, 'dynamic'> & { dynamic?: boolean }): void {
    this.uses.push({ dynamic: false, ...use });
  }

  program(program: hbs.AST.Program | undefined, scope: Scope): void {
    for (const statement of program?.body ?? []) this.statement(statement, scope);
  }

  private statement(statement: hbs.AST.Statement, scope: Scope): void {
    if (statement.type === 'MustacheStatement') return this.mustache(statement as hbs.AST.MustacheStatement, scope);
    if (statement.type === 'BlockStatement') return this.block(statement as hbs.AST.BlockStatement, scope);
    if (statement.type !== 'ContentStatement' && statement.type !== 'CommentStatement')
      throw new BrokenTemplateError(`"${this.text(statement)}" is not supported in flow templates`);
  }

  /** What a path means: a name of the flow's data, the data itself, or something else (null). */
  private target(path: Path, { contexts, blockParams }: Scope): { name: string | null; certain: boolean } | null {
    if (path.data) return path.parts[0] === 'root' ? { name: path.parts[1] ?? null, certain: true } : null;
    if (!isScoped(path) && !path.depth && blockParams.includes(path.parts[0])) return null;
    const context = contexts[contexts.length - 1 - path.depth];
    const passed = contexts.slice(contexts.length - path.depth);
    const certain = context !== 'unknown' && !passed.includes('unknown');
    if (certain && context !== 'root') return null;
    return { name: path.parts[0] ?? null, certain };
  }

  /** `whole`: whether the place may take the data itself, such as a loop or a condition. */
  private read(path: Path, scope: Scope, { whole }: { whole: boolean }): void {
    const target = this.target(path, scope);
    if (!target) return;
    const expression = this.text(path);
    if (target.name === null) {
      return this.add({ name: null, expression, dynamic: !whole || !target.certain, edits: this.wholeEdits(path) });
    }
    if (!target.certain) return this.add({ name: target.name, expression, edits: () => null });
    this.add({ name: target.name, expression, edits: this.nameEdits(path, target.name) });
  }

  private wholeEdits(path: Path): DataUse['edits'] {
    const steps = path.data ? '@root.' : '../'.repeat(path.depth);
    return (place, label) => (place.kind === 'at' && place.whole ? [this.at(path, `${steps}${label}.data`)] : null);
  }

  private nameEdits(path: Path, name: string): DataUse['edits'] {
    const text = this.text(path);
    const match = PATH_START.exec(text);
    const written = match?.[2] ?? '';
    const rest = text.slice(match?.[0].length ?? 0);
    const known = match !== null && written.replace(/^\[|\]$/g, '') === name;
    return (place, label) => {
      if (!known) return null;
      // A number has no parts: reading one was empty, and it still is.
      if (place.kind === 'literal') return rest === '' ? [this.at(path, place.text)] : [];
      const to = readPath(place, label, written);
      return to === null ? null : [this.at(path, `${match[1]}${to}${rest}`)];
    };
  }

  private expression(node: hbs.AST.Expression, scope: Scope, whole = false): void {
    if (isPath(node)) this.read(node, scope, { whole });
    if (node.type === 'SubExpression') this.call(node as hbs.AST.SubExpression, scope);
  }

  private mustache(statement: hbs.AST.MustacheStatement, scope: Scope): void {
    const { path } = statement;
    if (!isPath(path)) return this.literalField(path as hbs.AST.Literal & { original: unknown }, scope);
    const target = this.calledField(statement, scope);
    if (!target) return;
    const before = this.uses.length;
    this.read(path, scope, { whole: true });
    const use = this.uses[before];
    if (!use) return;
    const { edits } = use;
    // A number alone between braces would be read as the name of a field.
    use.edits = (place, label) => {
      const changes = edits(place, label);
      return place.kind === 'literal' && changes?.length ? this.numberInstead(statement, path, place.text) : changes;
    };
  }

  private numberInstead(statement: hbs.AST.MustacheStatement, path: Path, text: string): Edit[] {
    const [start] = this.template.span(statement);
    const plain = !statement.strip.open && !statement.strip.close && this.template.source[start - 1] !== '\\';
    return [plain ? this.at(statement, text) : this.at(path, `json ${text}`)];
  }

  /** `{{0}}` and `{{"a name"}}` read a field. */
  private literalField(literal: hbs.AST.Literal & { original: unknown }, scope: Scope): void {
    const context = scope.contexts[scope.contexts.length - 1];
    if (context === 'other') return;
    const name = String(literal.original);
    this.add({
      name,
      expression: this.text(literal),
      edits: (place, label) => {
        const to = context === 'root' ? readPath(place, label, `[${name}]`) : null;
        return to === null ? null : [this.at(literal, to)];
      },
    });
  }

  /** The arguments of a call. True when the call is none, and its path reads a field instead. */
  private calledField(call: Call, scope: Scope): boolean {
    const path = call.path as Path;
    const name = path.parts[0];
    const given = call.params.length > 0 || Boolean(call.hash);
    const isHelper = isSimple(path) && HELPERS.has(name) && !scope.blockParams.includes(name);
    if (!given) return !(isHelper && !FIELD_HELPERS.has(name));
    if (!isHelper) throw new BrokenTemplateError(`There is no template function "${this.text(call.path)}"`);
    this.arguments(name, call, scope);
    return false;
  }

  private call(call: hbs.AST.SubExpression, scope: Scope): void {
    if (!isPath(call.path) || this.calledField(call, scope))
      throw new BrokenTemplateError(`There is no template function "${this.text(call.path)}"`);
  }

  private arguments(helper: string, { params, hash }: Call, scope: Scope): void {
    for (const pair of hash?.pairs ?? []) this.expression(pair.value, scope);
    if (helper === 'lookup' && this.knownLookup(params, scope)) return;
    if (helper === 'render') return this.render(params[0], scope);
    const whole = ITERATORS.has(helper) || CONDITIONS.has(helper);
    for (const param of params) this.expression(param, scope, whole);
  }

  /** `lookup this "name"` reads a name like any other. */
  private knownLookup([data, key]: hbs.AST.Expression[], scope: Scope): boolean {
    if (!isPath(data) || (key?.type !== 'StringLiteral' && key?.type !== 'NumberLiteral')) return false;
    const target = this.target(data, scope);
    if (!target || target.name !== null) return false;
    const steps = data.data ? '@root.' : '../'.repeat(data.depth);
    this.add({
      name: String((key as hbs.AST.StringLiteral).value),
      expression: `lookup ${this.text(data)} ${this.text(key)}`,
      edits: (place, label) => {
        if (!target.certain || (place.kind !== 'at' && place.kind !== 'hidden')) return null;
        return place.kind === 'at' && place.whole
          ? [this.at(data, `${steps}${label}`), this.at(key, '"data"')]
          : [this.at(data, `${steps}${label}.data`)];
      },
    });
    return true;
  }

  /** A template in the template. One that comes from the data may read anything. */
  private render(param: hbs.AST.Expression | undefined, scope: Scope): void {
    if (param?.type !== 'StringLiteral') {
      if (param) this.expression(param, scope);
      const expression = `render ${param ? this.text(param) : ''}`.trim();
      return this.add({ name: null, expression, dynamic: true, edits: () => null });
    }
    const { value } = param as hbs.AST.StringLiteral;
    const [start, end] = this.template.span(param);
    const inner = new UseFinder(parseTemplate(value), this.shift + start + 1);
    inner.program(inner.template.program, { contexts: scope.contexts.slice(-1), blockParams: [] });
    const asWritten = this.template.source.slice(start + 1, end - 1) === value;
    const quote = this.template.source[start];
    for (const use of inner.uses) {
      const edits: DataUse['edits'] = (place, label) => {
        const changes = asWritten ? use.edits(place, label) : null;
        return changes?.some(({ text }) => text.includes(quote)) ? null : changes;
      };
      this.uses.push({ ...use, edits });
    }
  }

  private block(block: hbs.AST.BlockStatement, scope: Scope): void {
    const path = block.path as Path;
    if (!this.calledField(block, scope)) return this.helperBlock(path.parts[0], block, scope);
    const before = this.uses.length;
    this.read(path, scope, { whole: true });
    if (this.uses[before]) this.alsoCloseTag(this.uses[before], block);
    const contexts: Context[] = [...scope.contexts, 'unknown'];
    const params = [...scope.blockParams, ...(block.program?.blockParams ?? [])];
    this.program(block.program, { contexts, blockParams: params });
    this.program(block.inverse, scope);
  }

  private helperBlock(name: string, block: hbs.AST.BlockStatement, scope: Scope): void {
    this.program(block.program, {
      contexts: ITERATORS.has(name) ? [...scope.contexts, 'other'] : scope.contexts,
      blockParams: [...scope.blockParams, ...(block.program?.blockParams ?? [])],
    });
    this.program(block.inverse, scope);
  }

  /** `{{#name}}…{{/name}}`: both have to say the same. */
  private alsoCloseTag(use: DataUse, block: hbs.AST.BlockStatement): void {
    const { edits } = use;
    const [start, end] = this.template.span(block);
    const close = CLOSE_TAG.exec(this.template.source.slice(start, end));
    const opened = this.text(block.path);
    use.edits = (place, label) => {
      const changes = place.kind === 'literal' ? null : edits(place, label);
      if (!changes || changes.length !== 1) return changes;
      // An `{{else name}}` has no end of its own.
      if (close?.[2].trim() !== opened) return null;
      const from = start + this.shift + close.index + close[1].length;
      return [...changes, { start: from, end: from + close[2].length, text: changes[0].text }];
    };
  }
}

/** Every use of the flow's data in a template. Throws a `BrokenTemplateError`. */
export function findDataUses(source: string): DataUse[] {
  if (!source.includes('{{')) return [];
  const template = parseTemplate(source);
  const finder = new UseFinder(template);
  finder.program(template.program, { contexts: ['root'], blockParams: [] });
  return finder.uses;
}
