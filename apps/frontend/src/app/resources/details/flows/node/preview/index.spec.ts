import { describe, expect, it } from 'vitest';
import { get } from 'lodash-es';
import { ResourceFlowNodeType as Type } from '@attraccess/react-query-client';
import { getNodePreviewRows } from './index';
import en from '../en.json';
import de from '../de.json';

const keyTranslation = (key: string) => key;

describe('flow node previews', () => {
  it.each(Object.values(Type))('supports missing node data for %s', (type) => {
    expect(Array.isArray(getNodePreviewRows(type, keyTranslation, null))).toBe(true);
  });

  it.each([en, de])('uses existing translations for populated previews', (translations) => {
    const translate = (key: string) => {
      const value = get(translations, key);
      expect(typeof value, key).toBe('string');
      return String(value);
    };
    const data = {
      label: 'Start',
      minInactivityMinutes: '5',
      duration: 3,
      unit: 'minutes',
      path: 'payload.ready',
      comparisonOperator: '==',
      comparisonValue: 'true',
      entries: [{ key: 'result', value: 'ok' }],
      name: 'Material',
      notes: 'Finished',
      identifier: 'heartbeat',
      timeoutSeconds: 30,
      status: 'healthy',
      message: 'Stopped',
      source: 'any',
      watches: [{ key: 'ready', scope: 'resource' }],
      variables: [{ key: 'ready', value: 'true', scope: 'global', payloadPath: 'ready' }],
    };
    for (const type of Object.values(Type)) getNodePreviewRows(type, translate, { data });
  });

  it.each([
    ['en', en],
    ['de', de],
  ])('labels the meter-ready rows differently from the meter row (%s)', (_, translations) => {
    const translate = (key: string) => {
      const value = get(translations, key);
      expect(typeof value, key).toBe('string');
      return String(value);
    };
    const rows = getNodePreviewRows(Type.OUTPUT_RESOURCE_METERING_READY, translate, {
      data: { baselineValue: '100', source: 'Main meter' },
    });
    const labels = [
      translate('nodes.output.resource.metering.ready.config.meterId.label'),
      ...rows.map((row) => row.label),
    ];
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('translates the end-session target and shows the user id only for one user', () => {
    const translate = (key: string) => String(get(en, key));
    const rows = (data: Record<string, unknown>) =>
      getNodePreviewRows(Type.OUTPUT_RESOURCE_USAGE_END_SESSION, translate, { data });
    expect(rows({})).toEqual([
      { label: 'Which session', value: 'The triggering session' },
      { label: 'Notes', value: undefined },
    ]);
    expect(rows({ target: 'user', userId: '{{user.id}}' })).toEqual([
      { label: 'Which session', value: 'The session of a user' },
      { label: 'User id', value: '{{user.id}}' },
      { label: 'Notes', value: undefined },
    ]);
    expect(rows({ target: 'all' })[0]).toEqual({ label: 'Which session', value: 'All sessions' });
  });

  it('limits payload summaries to three entries and retains blank entry fallbacks', () => {
    const rows = getNodePreviewRows(Type.PROCESSING_SET_PAYLOAD, keyTranslation, {
      data: {
        entries: [{ key: 'one', value: '1' }, {}, { key: 'three', value: '3' }, { key: 'hidden', value: '4' }],
      },
    });
    expect(rows[0]).toMatchObject({ value: 'one = 1,  = , three = 3' });
  });

  it('keeps variable fields separate and includes a configured source', () => {
    const rows = getNodePreviewRows(Type.INPUT_VARIABLE_CHANGED, keyTranslation, {
      data: {
        watches: [{ key: 'ready', scope: 'global' }, {}],
        source: 'exclude-self',
      },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      entries: [
        {
          fields: [
            { value: 'ready' },
            { value: 'nodes.input.variable.changed.config.watches.items.scope.enum.global' },
          ],
        },
        { fields: [{ value: '-' }, { value: '-' }] },
      ],
    });
    expect(rows[1]).toMatchObject({ value: 'nodes.input.variable.changed.config.source.enum.exclude-self' });
  });

  it('does not assign core preview content to plugin or prototype names', () => {
    for (const type of ['plugin.example.output', '__proto__', 'toString'])
      expect(getNodePreviewRows(type, keyTranslation, null)).toEqual([]);
  });

  it('renders only the concise preview explicitly supplied by a plugin', () => {
    const preview = [
      { label: 'Device', value: 'Demo' },
      { label: 'Channel', value: 'Demo relay (DO1)' },
      { label: 'Action', value: 'Turn OFF' },
    ];
    expect(
      getNodePreviewRows(
        'plugin.example.command',
        keyTranslation,
        {
          data: { controllerId: 4, channelId: 'relay', value: false, password: 'do-not-display' },
        },
        { preview },
      ),
    ).toEqual(preview);
  });

  it('shows the resolved rows of a core device node like those of a plugin', () => {
    const preview = [{ label: 'Device', value: 'Lamp', translations: { de: { label: 'Gerät', value: 'Lampe' } } }];
    expect(getNodePreviewRows(Type.OUTPUT_DEVICE_CONTROL, keyTranslation, null, { preview }, 'de')).toEqual([
      { label: 'Gerät', value: 'Lampe' },
    ]);
  });

  it('ignores malformed plugin rows and limits a preview to four plain-text fields', () => {
    const rows = Array.from({ length: 6 }, (_, i) => ({ label: `Field ${i}`, value: String(i) }));
    expect(
      getNodePreviewRows('plugin.example.read', keyTranslation, null, {
        preview: [null, { label: 'Bad', value: {} }, { label: '', value: 'empty label' }, ...rows],
      }),
    ).toEqual(rows.slice(0, 4));
  });
});

it('selects exact and base locale overrides with safe fallback to plain strings', () => {
  const preview = [
    {
      label: 'Action',
      value: 'Turn OFF',
      translations: {
        de: { label: 'Aktion', value: 'Ausschalten' },
        'de-CH': { label: 'Aktion', value: 'Aus' },
        fr: { label: 'Action', value: {} },
      },
    },
  ];
  const rows = (locale: string) =>
    getNodePreviewRows('plugin.example.command', keyTranslation, null, { preview }, locale);
  expect(rows('de-DE')).toEqual([{ label: 'Aktion', value: 'Ausschalten' }]);
  expect(rows('de-CH')).toEqual([{ label: 'Aktion', value: 'Aus' }]);
  expect(rows('fr')).toEqual([{ label: 'Action', value: 'Turn OFF' }]);
  expect(rows('es')).toEqual([{ label: 'Action', value: 'Turn OFF' }]);
});

describe('If preview', () => {
  const value = (translations: object, data: Record<string, unknown> | null) => {
    const translate = (key: string) => String(get(translations, key));
    const [row] = getNodePreviewRows(Type.PROCESSING_IF, translate, data && { data });
    return 'value' in row ? row.value : undefined;
  };

  it.each([
    ['en', en, 'Not configured'],
    ['de', de, 'Nicht eingerichtet'],
  ])('says the condition is not set up (%s)', (_, translations, placeholder) => {
    for (const data of [
      null,
      {},
      { path: 'power' },
      { comparisonOperator: '>' },
      { path: '', comparisonOperator: '>' },
    ]) {
      expect(value(translations, data)).toBe(placeholder);
    }
  });

  it('shows a dash for a missing comparison value, and a complete condition as it is', () => {
    const condition = { path: 'power', comparisonOperator: '>' };
    expect(value(en, condition)).toBe('power > -');
    expect(value(en, { ...condition, comparisonValue: '' })).toBe('power > -');
    expect(value(en, { ...condition, comparisonValue: 0 })).toBe('power > 0');
    expect(value(en, { ...condition, comparisonValue: '5' })).toBe('power > 5');
  });
});
