import { describe, expect, it } from 'vitest';
import { buildInsertValueSections, type InsertValueTexts } from './buildInsertValueSections';
import { formatSampleValue } from './formatSampleValue';
import { stepTitlesByResultKey } from './stepTitlesByResultKey';

const texts: InsertValueTexts = {
  inputTitle: 'Input data',
  resourceTitle: 'Resource',
  variableTitles: { flow: 'Flow variables', resource: 'Resource variables', global: 'Global variables' },
  keyLabel: (key) => ({ user: 'User', username: 'Username', device: 'Device' })[key],
  stepSectionTitle: (step, key) => `${step} "${key}"`,
};

const summary = (sections: ReturnType<typeof buildInsertValueSections>) =>
  sections.map((section) => [section.title, section.items.map((item) => `${item.label}=${item.path}|${item.sample}`)]);

describe('buildInsertValueSections', () => {
  it('offers the input data by top-level key, then the resource, then the variables by scope', () => {
    const sections = buildInsertValueSections({
      input: {
        quantity: 3,
        user: { username: 'ada', groups: ['a'] },
        resource: { id: 7, name: 'Laser', type: 'machine', metadata: { room: 'B1' } },
        variables: { flow: { ignored: 1 } },
      },
      variables: [
        { scope: 'global', key: 'price', value: 2.5 },
        { scope: 'flow', key: 'count', value: 4 },
        { scope: 'resource', key: 'my key', value: 'x' },
      ],
      hasResource: true,
      texts,
    });
    expect(summary(sections)).toEqual([
      ['Input data', ['quantity=quantity|3']],
      ['User', ['Username=user.username|"ada"', 'groups › #1=user.groups.[0]|"a"']],
      [
        'Resource',
        [
          'id=resource.id|7',
          'name=resource.name|"Laser"',
          'type=resource.type|"machine"',
          'metadata › room=resource.metadata.room|"B1"',
        ],
      ],
      ['Flow variables', ['count=variables.flow.count|4']],
      ['Resource variables', ['my key=variables.resource.[my key]|"x"']],
      ['Global variables', ['price=variables.global.price|2.5']],
    ]);
  });

  it('offers the resource fields and variables without input data', () => {
    const sections = buildInsertValueSections({ input: undefined, variables: [], hasResource: true, texts });
    expect(summary(sections)).toEqual([
      ['Resource', ['id=resource.id|', 'name=resource.name|', 'type=resource.type|']],
    ]);
  });

  it('names a group after the step that put its values there', () => {
    const sections = buildInsertValueSections({
      input: { lamp: { value: 1 }, device: { value: 2 } },
      variables: [],
      hasResource: false,
      stepTitles: new Map([['lamp', 'Device state changed']]),
      texts,
    });
    expect(sections.map((section) => section.title)).toEqual(['Device state changed "lamp"', 'Device']);
  });

  it('leaves out the resource where runs have none', () => {
    expect(buildInsertValueSections({ input: {}, variables: [], hasResource: false, texts })).toEqual([]);
  });
});

describe('stepTitlesByResultKey', () => {
  const titleOf = (type: string) =>
    ({ 'input.device.event': 'Device event', 'output.device.control': 'Control' })[type] ?? type;

  it('maps the result name of each device step, and the default name when none is set', () => {
    const titles = stepTitlesByResultKey(
      [
        { type: 'input.device.event', data: { label: 'button' } },
        { type: 'output.device.control', data: {} },
        { type: 'processing.set-payload', data: { label: 'ignored' } },
      ],
      titleOf,
    );
    expect([...titles]).toEqual([
      ['button', 'Device event'],
      ['device', 'Control'],
    ]);
  });

  it('leaves out a name that steps of different kinds share', () => {
    const titles = stepTitlesByResultKey(
      [
        { type: 'input.device.event', data: {} },
        { type: 'output.device.control', data: {} },
      ],
      titleOf,
    );
    expect(titles.size).toBe(0);
  });
});

describe('formatSampleValue', () => {
  it('shows texts in quotes, cuts long ones and writes objects as JSON', () => {
    expect(formatSampleValue('a')).toBe('"a"');
    expect(formatSampleValue(null)).toBe('null');
    expect(formatSampleValue({ a: 1 })).toBe('{"a":1}');
    expect(formatSampleValue('x'.repeat(60))).toHaveLength(40);
    expect(formatSampleValue(undefined)).toBe('');
  });
});
