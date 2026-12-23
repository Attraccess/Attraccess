import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import explorerDe from './mqttExplorer/de.json';
import explorerEn from './mqttExplorer/en.json';
import nodesDe from './node/de.json';
import nodesEn from './node/en.json';
import repairDe from './repair/de.json';
import simpleModeDe from './simpleMode/de.json';
import simpleModeEn from './simpleMode/en.json';
import repairEn from './repair/en.json';
import editSessionDe from './editSession/de.json';
import editSessionEn from './editSession/en.json';

/** Every key with the placeholders of its text, sorted. */
function texts(value: object, path = ''): string[] {
  return Object.entries(value)
    .flatMap(([key, entry]) =>
      typeof entry === 'object'
        ? texts(entry, `${path}${key}.`)
        : [`${path}${key} ${(String(entry).match(/\{\{\w+\}\}/g) ?? []).sort().join()}`],
    )
    .sort();
}

describe.each([
  ['repair', repairEn, repairDe],
  ['MQTT explorer', explorerEn, explorerDe],
  ['nodes', nodesEn, nodesDe],
  ['simple mode', simpleModeEn, simpleModeDe],
  ['edit mode', editSessionEn, editSessionDe],
])('%s texts', (_name, en, de) => {
  it('have the same keys and placeholders in English and German', () => {
    expect(texts(de)).toEqual(texts(en));
  });
});

// Every other folder of the flow editor too, e.g. the insert-value picker and the node view.
const englishFiles = import.meta.glob<object>('./**/en.json', { eager: true, import: 'default' });
const germanFiles = import.meta.glob<object>('./**/de.json', { eager: true, import: 'default' });

describe.each(Object.keys(englishFiles).sort())('%s', (path) => {
  it('has the same keys and placeholders in German', () => {
    const german = germanFiles[path.replace(/en\.json$/, 'de.json')];
    expect(german, 'German texts').toBeDefined();
    expect(texts(german)).toEqual(texts(englishFiles[path]));
  });
});

it('shows the example expression of a template field as it is written', () => {
  const { result } = renderHook(() => useTranslations({ en: nodesEn, de: nodesDe }));
  expect(result.current.t('nodes.genericConfig.template.hint', { example: '{{device.value}}' })).toContain(
    'for example {{device.value}}.',
  );
});

// The device nodes get the same labels from the API (`failureBehaviorProperty`).
it.each([
  [
    'en',
    nodesEn,
    { 'fail-flow': 'Fail flow', 'failure-output': 'Use failure output', 'log-and-continue': 'Log and continue' },
  ],
  [
    'de',
    nodesDe,
    {
      'fail-flow': 'Flow abbrechen',
      'failure-output': 'Fehlerausgang nutzen',
      'log-and-continue': 'Protokollieren und weiter',
    },
  ],
])('names the On failure options of End active session like the other nodes do (%s)', (_, nodes, labels) => {
  const setting = nodes.nodes.output.resource.usage['end-session'].config.failureBehavior;
  expect(setting.enum).toEqual(labels);
  for (const label of Object.values(labels)) expect(setting.helpText).toContain(label);
  expect(nodes.nodes.failureEdgeNeverFires.fix).toBe(labels['failure-output']);
});
