import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { FlowRepairProblemCode as Code, type FlowRepairProblemDto } from '@attraccess/react-query-client';
import de from './de.json';
import en from './en.json';
import { problemMessage, repairProblemText } from './repairProblemText';

const DETAILS: Record<Code, FlowRepairProblemDto['details'][]> = {
  [Code.AMBIGUOUS_NAME]: [
    { name: 'temperature', first: '3:a', second: null },
    { name: '*', first: '3:b', second: '3:a' },
  ],
  [Code.NO_REPLACEMENT]: [{ name: 'topic' }, { name: null }],
  [Code.ANSWER_MAY_SET_VALUE]: [{ name: 'quantity' }],
  [Code.DYNAMIC_TEMPLATE]: [{ name: null }],
  [Code.BROKEN_TEMPLATE]: [{ message: 'Parse error' }],
  [Code.MISSING_MQTT_SERVER]: [{ serverId: 4 }],
  [Code.MISSING_COMPANION_PC]: [{ deviceId: 5 }],
  [Code.INVALID_SETTING]: [{ message: 'Select a state.' }],
  [Code.OLD_NODE_TYPE]: [{ replacement: 'output.device.control' }, { replacement: null }],
  [Code.UNKNOWN_NODE_TYPE]: [{}],
  [Code.WRONG_FLOW_KIND]: [{ scope: 'global' }, { scope: 'resource' }],
  [Code.UNKNOWN_DEVICE]: [{ provider: 'matter', providerName: 'Matter', deviceId: 'lamp' }],
  [Code.OLD_FILE_VERSION]: [{ version: 1 }, { version: null }],
  [Code.NOT_A_FLOW]: [
    { message: 'edges: expected array' },
    { message: 'x', reason: 'not_json' },
    { message: 'x', reason: 'no_nodes' },
    { message: 'x', reason: 'newer_version' },
  ],
  [Code.BROKEN_CONNECTION]: [{ edgeId: 'e', source: 'a', sourceHandle: 'x', target: 'b', targetHandle: null }],
};

const problem = (code: Code, details: FlowRepairProblemDto['details']): FlowRepairProblemDto => ({
  nodeId: 'a',
  nodeName: null,
  nodeType: null,
  field: null,
  expression: null,
  code,
  details,
});

function texts(language: object, code: Code, details: FlowRepairProblemDto['details']) {
  const { result } = renderHook(() => useTranslations({ en: language, de: language } as never));
  return repairProblemText(problem(code, details), {
    t: result.current.t,
    language: 'en',
    nodeTypeName: (type) => `name of ${type}`,
    nodeName: (id) => (id === 'a' ? 'Scale' : null),
  });
}

describe.each([
  ['en', en],
  ['de', de],
])('repairProblemText (%s)', (_language, language) => {
  it.each(Object.entries(DETAILS).flatMap(([code, all]) => all.map((details) => [code as Code, details] as const)))(
    'says why %s is a problem and what solves it (%j)',
    (code, details) => {
      const { why, fix } = texts(language, code, details);
      for (const text of [why, fix]) {
        expect(text.length).toBeGreaterThan(10);
        expect(text).not.toMatch(/!!!|\{\{|undefined|null/);
      }
    },
  );
});

describe('repairProblemText', () => {
  it('names the nodes a value can come from', () => {
    expect(texts(en, Code.AMBIGUOUS_NAME, { name: 'temperature', first: '3:a', second: null }).why).toBe(
      '"temperature" can come from the node Scale (a) or from what started the flow, depending on the path the run took.',
    );
  });

  it('keeps what a program says in English out of the sentence, and takes a translation where there is one', () => {
    const english = { message: 'Parse error on line 1' };
    expect(texts(de, Code.BROKEN_TEMPLATE, english)).toMatchObject({ message: english.message });
    expect(texts(de, Code.BROKEN_TEMPLATE, english).why).not.toContain('Parse');
    const both = { details: { message: 'Select a device.', messageDe: 'Ein Gerät auswählen.' } } as never;
    expect([problemMessage(both, 'en'), problemMessage(both, 'de')]).toEqual([
      'Select a device.',
      'Ein Gerät auswählen.',
    ]);
  });

  it('names the node that replaces an old one', () => {
    expect(texts(en, Code.OLD_NODE_TYPE, { replacement: 'output.device.control' }).fix).toContain(
      'name of output.device.control',
    );
  });
});
