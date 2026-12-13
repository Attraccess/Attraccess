import type { Property } from './index';

/** Whether the value is a template expression, as the API tells them apart. */
export const isTemplateValue = (value: unknown): value is string => typeof value === 'string' && value.includes('{{');

/** Plain text fields take an expression as it is; every other field needs a switch between a value and an expression. */
export function takesTemplateInsteadOfValue(schema: Property<unknown>): boolean {
  if (!schema.allowsTemplate) return false;
  return schema.type !== 'string' || !!schema.oneOf || !!schema.enum || !!schema.controlKind;
}
