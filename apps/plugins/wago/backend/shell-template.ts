/**
 * Fills a shell script from `scripts/`: every `@NAME@` marker gets the generated text of that name, and the
 * `# shellcheck` directives of the file stay out of the result. A marker without a value, or a value without a marker,
 * is a bug.
 */
export function fillShell(template: string, values: Record<string, string> = {}): string {
  const used = new Set<string>();
  const filled = template.replace(/^# shellcheck .*\n/gm, '').replace(/@([A-Z][A-Z0-9_]*)@/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`No value for ${name} in a shell script`);
    used.add(name);
    return value;
  });
  const unused = Object.keys(values).find((name) => !used.has(name));
  if (unused) throw new Error(`A shell script has no place for ${unused}`);
  return filled;
}
