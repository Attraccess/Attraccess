import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import type { DeviceDraft } from '../form/model/draft';
import { draftOf } from '../form/model/draftOf';
import type { DeviceTemplate } from './deviceTemplatesOf';

export type TemplateValues = Readonly<Record<string, string | boolean>>;

/** The questions of a template that still need an answer. */
export const missingInputs = ({ inputs }: DeviceTemplate, values: TemplateValues): string[] =>
  inputs
    .filter(({ key, required, type }) => required && type !== 'boolean' && String(values[key] ?? '').trim() === '')
    .map(({ key }) => key);

export const defaultsOf = ({ inputs }: DeviceTemplate): TemplateValues =>
  Object.fromEntries(
    inputs.flatMap(({ key, default: preset }): [string, string | boolean][] =>
      preset === undefined ? [] : [[key, preset]],
    ),
  );

/** The filled form, or what the template does not accept. */
export function buildFromTemplate(
  kind: CustomDeviceProviderKey,
  template: DeviceTemplate,
  values: TemplateValues,
  language: 'en' | 'de',
): { draft: DeviceDraft } | { problem: string } {
  try {
    const definition = template.build(values, language);
    return { draft: draftOf({ kind, name: '', definition, isSaved: false }) };
  } catch (error) {
    const [issue] = (error as { issues?: { message: string }[] }).issues ?? [];
    return { problem: issue?.message ?? String(error) };
  }
}
