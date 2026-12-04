import { toEventData, toJsonValue } from './normalize';

describe('toJsonValue', () => {
  it('keeps JSON values and turns matter.js values into bounded JSON', () => {
    expect(toJsonValue(true)).toEqual({ ok: true, value: true });
    expect(toJsonValue(undefined)).toEqual({ ok: true, value: null });
    expect(toJsonValue(5n)).toEqual({ ok: true, value: 5 });
    expect(toJsonValue(18446744073709551615n)).toEqual({ ok: true, value: '18446744073709551615' });
    expect(toJsonValue(new Uint8Array([0xde, 0xad]))).toEqual({ ok: true, value: 'dead' });
    expect(toJsonValue({ a: 1n, b: [1, 2], c: undefined, f: () => 1 })).toEqual({
      ok: true,
      value: { a: 1, b: [1, 2] },
    });
    expect(toJsonValue(new Date(0))).toEqual({ ok: true, value: '1970-01-01T00:00:00.000Z' });
  });

  it('refuses values beyond the bounds instead of cutting them', () => {
    expect(toJsonValue('x'.repeat(1_025)).ok).toBe(false);
    expect(toJsonValue(new Array(65).fill(0)).ok).toBe(false);
    expect(toJsonValue(Number.NaN).ok).toBe(false);
    expect(toJsonValue({ list: new Array(65).fill(0) }).ok).toBe(false);
    let deep: unknown = 1;
    for (let i = 0; i < 10; i += 1) deep = { deep };
    expect(toJsonValue(deep).ok).toBe(false);
    expect(toJsonValue(Symbol('x')).ok).toBe(false);
  });
});

describe('toEventData', () => {
  it('returns the event fields as a record, or null when absent or too large', () => {
    expect(toEventData({ operationSource: 3, fabricIndex: null })).toEqual({ operationSource: 3, fabricIndex: null });
    expect(toEventData(undefined)).toBeNull();
    expect(toEventData([1])).toBeNull();
    expect(
      toEventData({
        blob: 'x'.repeat(1_024),
        more: 'y'.repeat(1_024),
        and: 'z'.repeat(1_024),
        so: 'a'.repeat(1_024),
        on: 'b'.repeat(1_024),
        x: 'c'.repeat(1_024),
        y: 'd'.repeat(1_024),
        z: 'e'.repeat(1_024),
      }),
    ).toBeNull();
  });
});
