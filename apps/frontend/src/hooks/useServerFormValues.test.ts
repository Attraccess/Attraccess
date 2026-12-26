import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useServerFormValues } from './useServerFormValues';

interface Values {
  name: string;
  list: string[];
  nested: { a: string; b: string };
}
const empty: Values = { name: '', list: [], nested: { a: '', b: '' } };
const stored: Values = { name: 'Door', list: ['x'], nested: { a: '1', b: '2' } };

function mount(serverValues: Values | undefined, recordKey: number | undefined = 1) {
  return renderHook((props) => useServerFormValues({ ...props, emptyValues: empty }), {
    initialProps: { serverValues, recordKey },
  });
}

describe('useServerFormValues', () => {
  it('keeps changed values and lets the others follow the server, nested objects per key', () => {
    const { result, rerender } = mount(stored);
    act(() => result.current.setValues((v) => ({ ...v, list: ['x', 'typed'], nested: { ...v.nested, a: 'typed' } })));
    rerender({ serverValues: { name: 'Gate', list: ['y'], nested: { a: '3', b: '4' } }, recordKey: 1 });
    expect(result.current.values).toEqual({ name: 'Gate', list: ['x', 'typed'], nested: { a: 'typed', b: '4' } });
  });

  it('compares lists by content, so an equal copy is not an edit', () => {
    const { result, rerender } = mount(stored);
    act(() => result.current.setValues((v) => ({ ...v, list: [...v.list] })));
    rerender({ serverValues: { ...stored, list: ['y'] }, recordKey: 1 });
    expect(result.current.values.list).toEqual(['y']);
  });

  it('keeps an edit over several refetches and one made before the first load', () => {
    const { result, rerender } = mount(undefined);
    act(() => result.current.setValues((v) => ({ ...v, name: 'typed' })));
    rerender({ serverValues: stored, recordKey: 1 });
    rerender({ serverValues: { ...stored, name: 'Gate' }, recordKey: 1 });
    expect(result.current.values).toEqual({ ...stored, name: 'typed' });
  });

  it('starts from the stored values of another record', () => {
    const { result, rerender } = mount(stored);
    act(() => result.current.setValues((v) => ({ ...v, name: 'typed' })));
    rerender({ serverValues: undefined, recordKey: 2 });
    expect(result.current.values).toEqual(empty);
    rerender({ serverValues: { ...stored, name: 'Other' }, recordKey: 2 });
    expect(result.current.values.name).toBe('Other');
  });

  it('shows what was stored after a save, but keeps what was typed since', () => {
    const { result } = mount(stored);
    const submitted = { ...stored, name: ' New ' };
    act(() => result.current.setValues(submitted));
    act(() => result.current.setValues((v) => ({ ...v, list: ['later'] })));
    act(() => result.current.acceptSaved(submitted, { ...stored, name: 'New' }));
    expect(result.current.values).toEqual({ ...stored, name: 'New', list: ['later'] });
  });
});
