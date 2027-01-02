// `compatible_printers_condition`: how a profile without a printer list says which printers it is for. Only the terms
// the shipped profiles use are read; a condition with anything else matches no printer.
type Raw = Record<string, unknown>;

const first = (value: unknown): string => String(Array.isArray(value) ? (value[0] ?? '') : (value ?? ''));

const regexTerm = /^(\w+)\s*(=~|!~)\s*\/(.*)\/$/;
const equalsTerm = /^(\w+)(?:\[0\])?\s*==\s*([\d.]+)$/;
const flagTerm = /^(\w+)$/;

function holds(term: string, machine: Raw): boolean {
  const regex = regexTerm.exec(term);
  if (regex) {
    const [, key, operator, pattern] = regex;
    // The pattern is Orca's and may run over several lines of `printer_notes`.
    return new RegExp(`^(?:${pattern})$`, 's').test(first(machine[key])) === (operator === '=~');
  }
  const equals = equalsTerm.exec(term);
  if (equals) return Number(first(machine[equals[1]])) === Number(equals[2]);
  const flag = flagTerm.exec(term);
  return !!flag && first(machine[flag[1]]) === '1';
}

export function matchesCondition(condition: string, machine: Raw): boolean {
  return condition.split(/\s+and\s+/).every((term) => {
    try {
      return holds(term.trim(), machine);
    } catch {
      return false;
    }
  });
}
