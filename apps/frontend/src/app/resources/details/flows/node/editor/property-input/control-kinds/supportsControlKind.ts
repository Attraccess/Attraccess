import type { Property } from '../ScalarPropertyInputs';

/** Whether the property asks for a control kind that fits its type; otherwise it renders as a plain field. */
export function supportsControlKind(schema: Property<unknown>): boolean {
  const isNumeric = schema.type === 'number' || schema.type === 'integer';
  switch (schema.controlKind) {
    case 'slider':
    case 'position':
    case 'colorTemperature':
    case 'duration':
      return isNumeric;
    case 'color':
      return schema.type === 'string';
    case 'modeSelect':
      return (isNumeric || schema.type === 'string') && !!schema.oneOf?.length;
    case 'notice':
      return schema.type === 'string' && schema.readOnly === true;
    default:
      return false;
  }
}

/** A `notice` property is a read-only text box, never a value. */
export function isNoticeProperty(schema: Property<unknown>): boolean {
  return schema.controlKind === 'notice' && supportsControlKind(schema);
}
