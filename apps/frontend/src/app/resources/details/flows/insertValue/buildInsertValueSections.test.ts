import { describe, expect, it } from 'vitest';
import { buildInsertValueSections, type InsertValueTexts } from './buildInsertValueSections';
import { formatSampleValue } from './formatSampleValue';

const texts: InsertValueTexts = {
  inputTitle: 'Input data',
  resourceTitle: 'Resource',
  variableTitles: { flow: 'Flow variables', resource: 'Resource variables', global: 'Global variables' },
  keyLabel: (key) => ({ user: 'User', username: 'Username' })[key],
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

  it('leaves out the resource where runs have none', () => {
    expect(buildInsertValueSections({ input: {}, variables: [], hasResource: false, texts })).toEqual([]);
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
