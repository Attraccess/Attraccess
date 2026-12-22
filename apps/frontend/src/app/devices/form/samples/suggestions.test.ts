import { describe, expect, it } from 'vitest';
import type { MqttExplorerLiveMessage } from '../../../../utils/live-updates/types';
import { LiveSamplesStore } from './LiveSamplesStore';
import { MAX_PAYLOADS, MAX_SERVER_TEXT, MAX_TEXT, MAX_TOPICS, NO_SAMPLES, withMessages } from './serverSamples';
import {
  MAX_SHOWN,
  MAX_VALUES,
  hasSuggestions,
  pathSuggestions,
  recentPayloads,
  shortened,
  shownSuggestions,
  suggestionsOf,
  topicSuggestions,
  valueSuggestions,
} from './suggestions';

let clock = 0;
const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const message = (
  topic: string,
  text: string,
  extra: Partial<MqttExplorerLiveMessage> = {},
): MqttExplorerLiveMessage => ({
  topic,
  payload: base64(text),
  size: text.length,
  truncated: false,
  receivedAt: ++clock,
  ...extra,
});
const seen = (...messages: MqttExplorerLiveMessage[]) => withMessages(NO_SAMPLES, messages);
const values = (list: { value: string }[]) => list.map(({ value }) => value);

describe('the topics seen', () => {
  it('come most recent first, a topic seen again moving to the front', () => {
    const samples = seen(message('a', '1'), message('b', '2'), message('c', '3'), message('a', '4'));
    expect(values(topicSuggestions(samples))).toEqual(['a', 'c', 'b']);
  });

  it('are shown filtered by what was typed, case ignored, also when it is one of them', () => {
    const all = topicSuggestions(
      seen(message('tele/plug1/SENSOR', '{}'), message('stat/plug1/POWER', 'ON'), message('zigbee/remote', '{}')),
    );
    expect(values([...shownSuggestions(all, 'PLUG')])).toEqual(['stat/plug1/POWER', 'tele/plug1/SENSOR']);
    expect(values([...shownSuggestions(all, '')])).toHaveLength(3);
    expect(values([...shownSuggestions(all, 'zigbee/remote')])).toEqual(['zigbee/remote']);
    expect(values([...shownSuggestions(all, 'stat/plug1/POWER')])).toEqual(['stat/plug1/POWER']);
    expect(shownSuggestions(all, 'nothing like it')).toEqual([]);
  });

  it('keep longer topics that contain the picked one', () => {
    const all = topicSuggestions(
      seen(message('foo/bar/state', '1'), message('foo/bar/state/x', '2'), message('o', '3')),
    );
    expect(values([...shownSuggestions(all, 'foo/bar/state')])).toEqual(['foo/bar/state/x', 'foo/bar/state']);
  });

  it('are shown at most 50 at a time', () => {
    const many = Array.from({ length: 80 }, (_, index) => message(`t/${index}`, 'x'));
    expect(shownSuggestions(topicSuggestions(seen(...many)), 't/')).toHaveLength(MAX_SHOWN);
  });
});

describe('the memory', () => {
  it('keeps at most 500 topics per server, dropping the one seen longest ago', () => {
    const many = Array.from({ length: MAX_TOPICS + 20 }, (_, index) => message(`t/${index}`, String(index)));
    const samples = seen(...many);
    expect(samples.topics.size).toBe(MAX_TOPICS);
    expect(samples.topics.has('t/0')).toBe(false);
    expect(samples.topics.has(`t/${MAX_TOPICS + 19}`)).toBe(true);
  });

  it('drops the topic seen longest ago, not the one that came first', () => {
    const many = Array.from({ length: MAX_TOPICS }, (_, index) => message(`t/${index}`, 'x'));
    const samples = withMessages(seen(...many), [message('t/0', 'again'), message('new', 'x')]);
    expect(samples.topics.has('t/0')).toBe(true);
    expect(samples.topics.has('t/1')).toBe(false);
    expect(samples.topics.size).toBe(MAX_TOPICS);
  });

  it('keeps only the topic of a very long message, and drops old topics past the text kept per server', () => {
    const long = seen(message('big', `"${'x'.repeat(MAX_TEXT)}"`));
    expect(long.topics.get('big')?.payloads).toEqual([]);
    expect(long.size).toBe(0);

    const text = 'y'.repeat(MAX_TEXT / 2);
    const count = Math.ceil(MAX_SERVER_TEXT / text.length) + 5;
    const samples = seen(...Array.from({ length: count }, (_, index) => message(`t/${index}`, text)));
    expect(samples.size).toBeLessThanOrEqual(MAX_SERVER_TEXT);
    expect(samples.topics.has('t/0')).toBe(false);
    expect(samples.topics.has(`t/${count - 1}`)).toBe(true);
    // Added in batches, the count stays right too.
    const batched = withMessages(seen(message('a', 'abc')), [message('a', 'de'), message('b', 'f')]);
    expect(batched.size).toBe('abcdef'.length);
  });

  it('keeps the last 5 messages of a topic', () => {
    const samples = seen(...Array.from({ length: 12 }, (_, index) => message('t', String(index))));
    const payloads = samples.topics.get('t')?.payloads ?? [];
    expect(payloads).toHaveLength(MAX_PAYLOADS);
    expect(payloads.map(({ text }) => text)).toEqual(['11', '10', '9', '8', '7']);
  });

  it('stays the same for an empty batch, and the store tells only about real changes', () => {
    const store = new LiveSamplesStore();
    let calls = 0;
    const stop = store.subscribe(() => calls++);
    store.add(1, []);
    expect(calls).toBe(0);
    store.add(1, [message('a', '1')]);
    expect(calls).toBe(1);
    expect(store.of(1).topics.has('a')).toBe(true);
    expect(store.of(2)).toBe(NO_SAMPLES);
    expect(store.of(null)).toBe(NO_SAMPLES);
    stop();
    store.add(1, [message('b', '1')]);
    expect(calls).toBe(1);
  });
});

describe('the paths', () => {
  const tasmota = '{"Time":"2026-12-17T10:00:00","ENERGY":{"Power":12.4,"Today":0.31},"sensors":[{"value":3}]}';

  it('are the paths into the JSON messages of the topic, each with a value, in the syntax of the definition', () => {
    const samples = seen(message('tele/plug1/SENSOR', tasmota), message('other', '{"x":1}'));
    expect(pathSuggestions(samples, 'tele/plug1/SENSOR')).toEqual([
      { value: 'Time', detail: '2026-12-17T10:00:00' },
      { value: 'ENERGY.Power', detail: '12.4' },
      { value: 'ENERGY.Today', detail: '0.31' },
      { value: 'sensors[0].value', detail: '3' },
    ]);
  });

  it('give the newest value of a path, and paths only older messages had', () => {
    const samples = seen(message('t', '{"a":1,"old":true}'), message('t', '{"a":2}'));
    expect(pathSuggestions(samples, 't')).toEqual([
      { value: 'a', detail: '2' },
      { value: 'old', detail: 'true' },
    ]);
  });

  it('come from all topics a filter with wildcards matches', () => {
    const samples = seen(message('z2m/remote/a', '{"action":"single"}'), message('z2m/lamp', '{"state":"ON"}'));
    expect(values(pathSuggestions(samples, 'z2m/remote/+'))).toEqual(['action']);
    expect(values(pathSuggestions(samples, 'z2m/#'))).toEqual(['state', 'action']);
    expect(pathSuggestions(samples, 'z2m')).toEqual([]);
  });

  it('are none for text, malformed JSON, binary and cut-off messages, and those do not break anything', () => {
    const samples = seen(
      message('text', 'ON'),
      message('broken', '{"a":'),
      { ...message('binary', ''), payload: btoa('\u0000\u0001\u00ff\u00fe') },
      message('cut', '{"a":1}', { truncated: true }),
      { ...message('garbage', ''), payload: '%%%' },
    );
    for (const topic of ['text', 'broken', 'binary', 'cut', 'garbage']) {
      expect(pathSuggestions(samples, topic)).toEqual([]);
    }
    expect(values(topicSuggestions(samples))).toContain('binary');
    expect(values(valueSuggestions(samples, 'broken', ''))).toEqual(['{"a":']);
    expect(samples.topics.get('binary')?.payloads).toEqual([]);
  });
});

describe('the values', () => {
  it('are the distinct values at the path, the most recent first', () => {
    const samples = seen(
      message('z2m/remote/a', '{"action":"single"}'),
      message('z2m/remote/b', '{"action":"double"}'),
      message('z2m/remote/a', '{"action":"single"}'),
      message('z2m/remote/a', '{"action":"hold"}'),
    );
    expect(values(valueSuggestions(samples, 'z2m/remote/+', 'action'))).toEqual(['hold', 'single', 'double']);
    expect(valueSuggestions(samples, 'z2m/remote/+', 'missing')).toEqual([]);
  });

  it('are whole messages without a path, leaving out empty ones', () => {
    const samples = seen(
      message('stat/plug1/POWER', 'ON'),
      message('stat/plug1/POWER', ''),
      message('stat/plug1/POWER', 'OFF'),
    );
    expect(values(valueSuggestions(samples, 'stat/plug1/POWER', ' '))).toEqual(['OFF', 'ON']);
  });

  it('leave out values over several lines, which a single-line field cannot hold', () => {
    const samples = seen(message('t', 'ON'), message('t', 'line 1\nline 2'), message('t', '{"a":"b"}'));
    expect(values(valueSuggestions(samples, 't', ''))).toEqual(['{"a":"b"}', 'ON']);
  });

  it('are at most 20', () => {
    const samples = seen(...Array.from({ length: 30 }, (_, index) => message(`t/${index}`, String(index))));
    expect(valueSuggestions(samples, 't/+', '')).toHaveLength(MAX_VALUES);
  });
});

describe('the recent messages of an action', () => {
  it('are the last distinct messages on its topic', () => {
    const samples = seen(
      message('cmnd/plug1/POWER', 'ON'),
      message('cmnd/plug1/POWER', 'OFF'),
      message('cmnd/plug1/POWER', 'ON'),
    );
    expect(recentPayloads(samples, 'cmnd/plug1/POWER')).toEqual(['ON', 'OFF']);
    expect(recentPayloads(samples, 'cmnd/other')).toEqual([]);
  });
});

it('cuts long texts for a list onto one line', () => {
  expect(shortened('short')).toBe('short');
  expect(shortened('a\n  b')).toBe('a b');
  expect(shortened('x'.repeat(100), 10)).toBe(`${'x'.repeat(9)}…`);
});

describe('a source', () => {
  it('lists what its kind of field suggests, and says cheaply whether there is anything', () => {
    const samples = seen(message('t', '{"a":"b"}'));
    expect(values(suggestionsOf(samples, { kind: 'topics' }))).toEqual(['t']);
    expect(values(suggestionsOf(samples, { kind: 'paths', topic: 't' }))).toEqual(['a']);
    expect(values(suggestionsOf(samples, { kind: 'values', topic: 't', path: 'a' }))).toEqual(['b']);
    expect(hasSuggestions(samples, { kind: 'paths', topic: 'other' })).toBe(false);
    expect(hasSuggestions(samples, { kind: 'values', topic: 't', path: 'a' })).toBe(true);
    expect(hasSuggestions(NO_SAMPLES, { kind: 'topics' })).toBe(false);
  });

  it('with a filter that is not valid names only the topic of that exact name', () => {
    const samples = seen(message('a/x/b', '{"v":1}'));
    expect(pathSuggestions(samples, 'a/#/b')).toEqual([]);
  });
});
