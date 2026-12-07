// The value a command's field starts from (ATT-1548 QA): a current value outside the bounds must not block an optional
// argument, so a closed valve (level 0 %) still opens without a level.
import { describe, expect, it } from 'vitest';
import type { CapabilityValueState, CommandArgument } from '../../../../shared/profiles';
import type { CommandAvailability, CommandDefinition } from '../../../../shared/profiles';
import { argumentFields, initialValue, isValid, type ArgumentField } from './argumentFields';

const field = (required: boolean): ArgumentField => ({
  argument: {
    name: 'targetLevel',
    type: 'integer',
    required,
    min: 1,
    max: 100,
    labelKey: 'x',
    reflects: 'level',
    unit: '%',
  } as CommandArgument,
  kind: 'number',
  min: 1,
  max: 100,
  step: 10,
  integer: true,
  options: null,
});
const level = (current: number) => [{ key: 'level', value: current, unit: '%' } as CapabilityValueState];

describe('initialValue', () => {
  it('starts from the current value when it may be sent', () => {
    expect(initialValue(field(false), level(40))).toBe('40');
  });

  it('starts an optional field empty when the current value is out of its bounds, so the command stays sendable', () => {
    const start = initialValue(field(false), level(0));
    expect(start).toBe('');
    expect(isValid(field(false), start)).toBe(true);
  });

  it('keeps an out-of-bounds current value in a required field, which then asks for a valid one', () => {
    expect(initialValue(field(true), level(0))).toBe('0');
  });
});

describe('a level with device steps (valve LevelStep 10)', () => {
  const command = {
    id: 'open',
    args: [
      {
        name: 'targetLevel',
        type: 'integer',
        required: false,
        min: 1,
        max: 100,
        labelKey: 'x',
        control: 'slider',
        unit: '%',
        constraintsFrom: { step: 'levelStep' },
      },
    ],
  } as unknown as CommandDefinition;
  const availability = {
    arguments: [{ name: 'targetLevel', available: true, min: null, max: null, step: 10, options: null }],
  } as unknown as CommandAvailability;
  const [level] = argumentFields(command, availability);

  it('starts at the first step, so the slider and the number field share one grid', () => {
    expect(level).toMatchObject({ min: 10, max: 100, step: 10 });
  });

  it('takes the steps and refuses a value between them', () => {
    expect(isValid(level, '50')).toBe(true);
    expect(isValid(level, '100')).toBe(true);
    expect(isValid(level, '55')).toBe(false);
    expect(isValid(level, '5')).toBe(false);
  });
});
