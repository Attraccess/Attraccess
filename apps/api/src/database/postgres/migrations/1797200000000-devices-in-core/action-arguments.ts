// The arguments of one action: what its device gets from the flow, and the settings of the node that fill them in.
import type { CustomDeviceArgument } from '@attraccess/application-models';
import type { Data } from './flows';
import { cut, uniqueKey } from './names';
import type { Parts } from './split-template';

const MAX_ARGUMENTS = 50;

export class ActionArguments {
  private readonly keys = new Map<string, string>();
  private readonly list: { key: string; name: string; expression: string; multiline: boolean }[] = [];

  /** The text of the device: `{{args.key}}` for every expression. `name` is what the field is called. */
  fill(parts: Parts, name: string): string {
    return parts.map((part) => ('text' in part ? part.text : `{{args.${this.keyOf(part.expression, name)}}}`)).join('');
  }

  private keyOf(expression: string, field: string): string {
    const known = this.keys.get(expression);
    if (known) return known;
    const inner = expression.replace(/^\{+~?|~?\}+$/g, '').trim();
    const isWhole = inner.includes('{{') || inner.includes('\n');
    const name = isWhole ? field : cut(inner, 100);
    const key = uniqueKey(name.replace(/^json /, ''), new Set(this.keys.values()), 40);
    this.keys.set(expression, key);
    this.list.push({ key, name, expression, multiline: isWhole });
    return key;
  }

  get tooMany(): boolean {
    return this.list.length > MAX_ARGUMENTS;
  }

  definitions(): CustomDeviceArgument[] {
    return this.list.map(({ key, name, multiline }) => ({
      key,
      name,
      required: true,
      type: 'text',
      default: null,
      multiline,
    }));
  }

  /** `arg_<key>` of the node. */
  settings(rewrite: (expression: string) => string): Data {
    return Object.fromEntries(this.list.map(({ key, expression }) => [`arg_${key}`, rewrite(expression)]));
  }
}
