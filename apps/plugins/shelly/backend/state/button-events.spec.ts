import { countedEvents, notifiedEvents } from './button-events';

describe('pushes a later device reports', () => {
  it('takes the pushes, and not the press and release around them', () => {
    const events = ['btn_down', 'single_push', 'btn_up', 'double_push', 'triple_push', 'long_push', 'ota_begin'].map(
      (event) => ({ component: 'input:1', id: 1, event, ts: 1 }),
    );
    expect(notifiedEvents({ ts: 1, events })).toEqual([
      { part: 'input:1', event: 'short', reported: 'single_push' },
      { part: 'input:1', event: 'double', reported: 'double_push' },
      { part: 'input:1', event: 'triple', reported: 'triple_push' },
      { part: 'input:1', event: 'long', reported: 'long_push' },
    ]);
  });

  it('takes nothing from a message it cannot read', () => {
    for (const params of [null, {}, { events: 'x' }, { events: [null, { event: 'single_push' }] }]) {
      expect(notifiedEvents(params)).toEqual([]);
    }
  });
});

describe('pushes a Gen1 device counts', () => {
  const status = (event_cnt: unknown, event: unknown = 'S') => ({ inputs: [{ input: 0, event, event_cnt }] });

  it.each([
    ['S', 'short'],
    ['SS', 'double'],
    ['SSS', 'triple'],
    ['L', 'long'],
  ])('reads %s as %s', (reported, event) => {
    expect(countedEvents(status(1), status(2, reported))).toEqual([{ part: 'input:0', event, reported }]);
  });

  it('is one push at most, also when the counter went on by more or started over', () => {
    expect(countedEvents(status(1), status(4))).toHaveLength(1);
    expect(countedEvents(status(65_535), status(0))).toHaveLength(1);
  });

  it.each([
    ['the counter stands', status(2), status(2)],
    ['the device restarted', status(500), status(0)],
    ['what it was is gone already', status(1), status(2, '')],
    ['there is no counter', { inputs: [{ input: 0 }] }, { inputs: [{ input: 1 }] }],
    ['the input is new', {}, status(2)],
    ['nothing is an input', status(1), { inputs: [null] }],
  ])('is none when %s', (_name, before, after) => {
    expect(countedEvents(before, after)).toEqual([]);
  });
});
