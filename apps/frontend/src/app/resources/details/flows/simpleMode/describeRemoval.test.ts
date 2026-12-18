import { describe, expect, it } from 'vitest';
import { describeRemoval } from './describeRemoval';
import en from './en.json';

const t = (key: string, values: Record<string, string> = {}) => {
  const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], en) as string;
  return text.replace(/{{(\w+)}}/g, (_match, name: string) => values[name]);
};
const names = (type: string) => (type === 'output.device.control' ? 'Control device' : type);
const settings = (setting: string) => (setting === 'identifier' ? 'the identifier' : `the setting '${setting}'`);

describe('describeRemoval', () => {
  it('names a removed node by its type and label', () => {
    const removal = { kind: 'node', nodeId: 'a', nodeType: 'output.device.control', label: 'Laser plug' } as const;
    expect(describeRemoval(removal, names, String, settings, t)).toBe("Control device 'Laser plug' is removed");
    expect(describeRemoval({ ...removal, label: undefined }, names, String, settings, t)).toBe(
      'Control device is removed',
    );
  });

  it('says that failure handling resets to the default', () => {
    const removal = {
      kind: 'setting',
      nodeId: 'a',
      nodeType: 'output.device.control',
      label: 'Laser plug',
      setting: 'failureBehavior',
    } as const;
    expect(describeRemoval(removal, names, String, settings, t)).toBe(
      "Control device 'Laser plug': failure handling resets to the default",
    );
  });

  it('names other settings and connections', () => {
    expect(
      describeRemoval({ kind: 'setting', nodeId: 'a', nodeType: 'x', setting: 'note' }, names, String, settings, t),
    ).toBe("x: the setting 'note' is removed");
    expect(
      describeRemoval({ kind: 'edge', edgeId: 'e', source: 'a', target: 'b' }, names, (id) => `#${id}`, settings, t),
    ).toBe('The connection from #a to #b is removed');
  });

  it('says that a setting simple mode writes itself goes back to its value', () => {
    const removal = { kind: 'setting', nodeId: 'a', nodeType: 'x', label: 'Plug', setting: 'identifier' } as const;
    expect(describeRemoval(removal, names, String, settings, t)).toBe(
      "x 'Plug': the identifier resets to what simple mode uses",
    );
  });
});
