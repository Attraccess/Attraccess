import { describe, expect, it } from 'vitest';
import { settingsToReset, topicNodeData, type TopicKind } from './topicNodes';

const saved = { deviceId: 'lamp', key: 'value' };
const event: TopicKind = { as: 'event' };
const state = (type: 'boolean' | 'number' | 'text'): TopicKind => ({ as: 'state', type });

describe('topicNodeData', () => {
  it('names the result of a new node', () => {
    expect(topicNodeData(saved, event)).toEqual({
      provider: 'custom',
      deviceId: 'lamp',
      part: 'main',
      event: 'value',
      label: 'device',
    });
  });

  it.each([
    ['limit', state('number'), { startWhen: 'below', limit: 3, hysteresis: 1 }, []],
    ['limit on a switch', state('boolean'), { startWhen: 'below', limit: 3, hysteresis: 1 }, ['startWhen']],
    ['switch value', state('boolean'), { startWhen: 'becomes', equals: 'true' }, []],
    ['switch value on a text', state('text'), { startWhen: 'becomes', equals: 'true' }, ['startWhen']],
    ['text', state('text'), { startWhen: 'becomes', equals: 'done' }, []],
    ['text on a number', state('number'), { startWhen: 'becomes', equals: 'done' }, ['startWhen']],
    ['minimum change', state('number'), { startWhen: 'any', minimumChange: 5 }, []],
    ['minimum change on a text', state('text'), { minimumChange: 5 }, ['minimumChange']],
    ['no condition', state('text'), { startWhen: 'any', minimumInterval: 5, checkCurrent: true }, []],
    ['missed events', event, { includeMissed: true, filter_kind: '' }, []],
    ['event filter', event, { filter_kind: 'long' }, ['filters']],
    ['failure and last value', state('number'), { failureBehavior: 'failure-output', readFrom: 'last' }, []],
    ['asking the device', state('number'), { readFrom: 'device' }, ['readFrom']],
  ])('keeps or resets: %s', (_name, kind, settings, resets) => {
    expect(settingsToReset(settings, kind)).toEqual(resets);
    const data = topicNodeData(saved, kind, settings);
    if (resets.length === 0) expect(data).toMatchObject(settings);
    else expect(Object.keys(data).sort()).toEqual(['deviceId', 'label', 'part', 'provider', kind.as].sort());
  });
});
