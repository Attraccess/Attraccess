import type { DeviceTemplate } from './deviceTemplate';

export type TemplateValues = Readonly<Record<string, string | boolean>>;

/** The questions of a template that still need an answer. */
export const missingInputs = ({ inputs }: DeviceTemplate<unknown>, values: TemplateValues): string[] =>
  inputs
    .filter(({ key, required, type }) => required && type !== 'boolean' && String(values[key] ?? '').trim() === '')
    .map(({ key }) => key);

export const defaultsOf = ({ inputs }: DeviceTemplate<unknown>): TemplateValues =>
  Object.fromEntries(
    inputs.flatMap(({ key, default: preset }): [string, string | boolean][] =>
      preset === undefined ? [] : [[key, preset]],
    ),
  );

/** The filled form of the template's kind (`draftOf`), or what the template does not accept. */
export function buildFromTemplate<Definition, Draft>(
  template: DeviceTemplate<Definition>,
  values: TemplateValues,
  language: 'en' | 'de',
  draftOf: (definition: Definition) => Draft,
): { draft: Draft } | { problem: string } {
  try {
    return { draft: draftOf(template.build(values, language)) };
  } catch (error) {
    const [issue] = (error as { issues?: { message: string }[] }).issues ?? [];
    return { problem: issue?.message ?? String(error) };
  }
}
