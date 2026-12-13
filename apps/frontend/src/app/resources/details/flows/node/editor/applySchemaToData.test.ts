import { describe, expect, it } from 'vitest';
import { applySchemaToData } from './applySchemaToData';
import type { Property } from './property-input/index';

type Properties = Record<string, Property<unknown>>;
const object = (properties: Properties): Property<unknown> => ({ type: 'object', properties });
const choice = (...values: string[]): Property<unknown> => ({
  type: 'string',
  oneOf: values.map((value) => ({ const: value })),
  refreshesSchema: true,
});
const hiddenPart = { type: 'string', hidden: true, default: 'main' } as Property<unknown>;

const apply = (
  properties: Properties,
  data: Record<string, unknown>,
  { previous = {}, dropped = {} }: { previous?: Properties; dropped?: Record<string, unknown> } = {},
) => applySchemaToData({ schema: object(properties), previous, data, dropped });

describe('applySchemaToData', () => {
  it('remembers the arguments of an action and gives them back when it is chosen again', () => {
    const action = choice('dim', 'on');
    const toOn = apply({ action }, { action: 'on', arg_level: 5 });
    expect(toOn.data).toEqual({ action: 'on' });
    expect(toOn.dropped).toEqual({ arg_level: 5 });

    const back = apply({ action, arg_level: { type: 'number' } }, { action: 'dim' }, { dropped: toOn.dropped });
    expect(back).toMatchObject({ data: { action: 'dim', arg_level: 5 }, refresh: false });
  });

  it('gives no value back that the field does not take', () => {
    const { data } = apply({ arg_level: { type: 'number', maximum: 3 } }, {}, { dropped: { arg_level: 5 } });
    expect(data).toEqual({});
  });

  it('resolves once more when a choice came back that other fields depend on', () => {
    expect(apply({ startWhen: choice('above') }, {}, { dropped: { startWhen: 'above' } }).refresh).toBe(true);
  });

  it('keeps hidden settings and lets the default of a hidden one win', () => {
    const properties: Properties = { part: hiddenPart, action: { hidden: true } as Property<unknown> };
    expect(apply(properties, { part: 'relay2', action: 'dim' })).toMatchObject({
      data: { part: 'main', action: 'dim' },
      refresh: true,
    });
    expect(apply(properties, { action: 'dim' })).toMatchObject({ data: { part: 'main' }, refresh: false });
  });

  it('replaces the only part of the device before by the default of the new one', () => {
    const part = { ...choice('relay1', 'relay2'), default: 'relay1' };
    expect(apply({ part }, { part: 'main' }, { previous: { part: hiddenPart } })).toMatchObject({
      data: { part: 'relay1' },
      refresh: true,
    });
  });
});
