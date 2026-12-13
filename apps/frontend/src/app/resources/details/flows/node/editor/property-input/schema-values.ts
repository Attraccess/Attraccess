import type { Property } from './index';
import { isNoticeProperty } from './control-kinds/supportsControlKind';
import { isTemplateValue } from './templateValue';

export function initializeValue(schema: Property<unknown>, value: unknown, required = false): unknown {
  if (isNoticeProperty(schema)) return undefined;
  if (schema.default !== undefined && (value === undefined || schema.readOnly || schema.hidden)) {
    value = structuredClone(schema.default);
  }
  if (schema.type === 'object' && schema.properties) {
    const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
    const result: Record<string, unknown> = { ...source };
    for (const [name, property] of Object.entries(schema.properties)) {
      const next = initializeValue(property, source[name], schema.required?.includes(name));
      if (next !== undefined) result[name] = next;
    }
    return value !== undefined || required || Object.keys(result).length ? result : undefined;
  }
  if (schema.type === 'array' && Array.isArray(value) && schema.items) {
    return value.map((item) => initializeValue(schema.items as Property<unknown>, item, true));
  }
  if (value === undefined && required) {
    if (schema.type === 'boolean') return false;
    if (schema.type === 'string' && !schema.enum && !schema.oneOf) return '';
    if (schema.type === 'array') return [];
    if (schema.type === 'object') return {};
  }
  return value;
}

export function isValueValid(schema: Property<unknown>, value: unknown, required = false): boolean {
  if (isNoticeProperty(schema)) return true;
  if (value === undefined || value === null || value === '') return !required;
  if (schema.allowsTemplate && isTemplateValue(value)) return true;
  const choices = schema.oneOf?.map((item) => item.const) ?? schema.enum;
  if (choices && !choices.some((choice) => String(choice) === String(value))) return false;
  if (schema.type === 'boolean' && typeof value !== 'boolean') return false;
  if (schema.type === 'string' && typeof value !== 'string') return false;
  if (schema.type === 'number' || schema.type === 'integer') return isNumericValueValid(schema, value);
  if (schema.type === 'object' && schema.properties) {
    if (typeof value !== 'object' || Array.isArray(value)) return false;
    const object = value as Record<string, unknown>;
    if (
      schema.required?.some(
        (name) =>
          !(schema.properties?.[name] && isNoticeProperty(schema.properties[name])) &&
          (object[name] === undefined || object[name] === null || object[name] === ''),
      )
    )
      return false;
    return Object.entries(schema.properties).every(([name, property]) =>
      isValueValid(property, object[name], schema.required?.includes(name)),
    );
  }
  if (schema.type === 'array' && !Array.isArray(value)) return false;
  if (schema.type === 'array' && schema.minItems !== undefined && (value as unknown[]).length < schema.minItems)
    return false;
  if (schema.type === 'array' && schema.items && Array.isArray(value)) {
    return value.every((item) => isValueValid(schema.items as Property<unknown>, item, true));
  }
  return true;
}

function isNumericValueValid(schema: Property<unknown>, value: unknown): boolean {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return false;
  if (schema.type === 'integer' && !Number.isInteger(numeric)) return false;
  if (schema.minimum !== undefined && numeric < schema.minimum) return false;
  if (schema.maximum !== undefined && numeric > schema.maximum) return false;
  if (schema.exclusiveMinimum !== undefined && numeric <= schema.exclusiveMinimum) return false;
  return true;
}

const choicesOf = (schema?: Property<unknown>): string[] | undefined =>
  (schema?.oneOf?.map((item) => item.const) ?? schema?.enum)?.map(String);

/** What a property offered; a hidden one with a default offered just that. */
const offeredBy = (property?: Property<unknown>): string[] | undefined => {
  if (property?.hidden) return property.default === undefined ? undefined : [property.default].flat().map(String);
  return choicesOf(property?.type === 'array' ? property.items : property);
};

/**
 * Drops the choices that the previous schema offered and the next one no longer does where the field has a default, which
 * then applies again. Without one the choice stays and is marked: it has to be replaced by hand. A choice that was not
 * offered before either (its device is gone) stays as it was saved, and so does every choice while there is nothing to
 * choose from (devices cannot be listed now). `refresh`: a dropped choice decides what the schema offers, so it has to
 * be resolved once more.
 */
export function dropWithdrawnChoices(
  previous: Record<string, Property<unknown>>,
  next: Record<string, Property<unknown>>,
  data: Record<string, unknown>,
): { data: Record<string, unknown>; refresh: boolean } {
  const kept = { ...data };
  let refresh = false;
  for (const [name, property] of Object.entries(next)) {
    if (property.hidden) continue;
    const before = offeredBy(previous[name]);
    const now = offeredBy(property);
    if (property.default === undefined || !before || !now?.length) continue;
    const chosen = [data[name]].flat().map(String);
    if (!chosen.some((value) => before.includes(value) && !now.includes(value))) continue;
    delete kept[name];
    refresh ||= property.refreshesSchema === true;
  }
  return { data: kept, refresh };
}
