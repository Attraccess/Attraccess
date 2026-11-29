import { effectiveFormFlags, type FormRequiredFlags } from './resource-form-records';

describe('effectiveFormFlags', () => {
  const flags: (keyof FormRequiredFlags)[] = [
    'isRequiredOnResourceUsageStart',
    'isRequiredOnResourceUsageTakeOver',
    'isRequiredOnResourceUsageEnd',
    'isRequiredOnResourceUsageProjectSwitch',
    'isRequiredOnResourceUsageProjectReassign',
  ];
  const all = <T>(value: T) => Object.fromEntries(flags.map((flag) => [flag, value])) as Record<string, T>;

  it.each([true, false])('takes the form default %p without an override and for a null flag', (value) => {
    expect(effectiveFormFlags(all(value) as never, null)).toEqual(all(value));
    expect(effectiveFormFlags(all(value) as never, all(null) as never)).toEqual(all(value));
  });

  it.each(flags)('lets an override change %s alone, in both directions', (flag) => {
    for (const value of [true, false]) {
      const override = { ...all(null), [flag]: value };

      expect(effectiveFormFlags(all(!value) as never, override as never)).toEqual({ ...all(!value), [flag]: value });
    }
  });
});
