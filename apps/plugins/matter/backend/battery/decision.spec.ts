import { decide, DEFAULT_LEVELS, NO_NOTICES, validLevels, type BatteryReading, type NoticeState } from './decision';

const NOW = '2026-12-07T10:00:00.000Z';
const reading = (overrides: Partial<BatteryReading> = {}): BatteryReading => ({
  percent: null,
  chargeLevel: null,
  replacementNeeded: null,
  chargingFault: null,
  ...overrides,
});

/** Feeds readings one after the other and collects what each sends. */
function run(readings: BatteryReading[], start: NoticeState = NO_NOTICES) {
  let state = start;
  const sent: string[][] = [];
  for (const entry of readings) {
    const result = decide(state, entry, DEFAULT_LEVELS, NOW);
    state = result.next;
    sent.push(result.send);
  }
  return { state, sent };
}

describe('battery notice decision', () => {
  it('warns once at the warning level and once more at critical, never twice for the same level', () => {
    const { sent } = run([50, 20, 18, 10, 9, 15].map((percent) => reading({ percent })));
    expect(sent).toEqual([[], ['warning'], [], ['critical'], [], []]);
  });

  it('does not warn after critical, even when the percent recovers a little', () => {
    const { sent } = run([9, 12, 16, 19].map((percent) => reading({ percent })));
    expect(sent).toEqual([['critical'], [], [], []]);
  });

  it('re-arms only at threshold + 5 points, then notifies again', () => {
    const { sent } = run([20, 24, 19, 25, 20].map((percent) => reading({ percent })));
    expect(sent).toEqual([['warning'], [], [], [], ['warning']]);
  });

  it('uses the charge level when there is no percent, re-arming when it is ok again', () => {
    const levels = ['warning', 'warning', 'critical', 'ok', 'warning'] as const;
    const { sent } = run(levels.map((chargeLevel) => reading({ chargeLevel })));
    expect(sent).toEqual([['warning'], [], ['critical'], [], ['warning']]);
  });

  it('notifies a replacement and a charge fault once until each clears', () => {
    const { sent } = run([
      reading({ replacementNeeded: true, chargingFault: true }),
      reading({ replacementNeeded: true, chargingFault: true }),
      reading({ replacementNeeded: false, chargingFault: false }),
      reading({ replacementNeeded: true, chargingFault: true }),
    ]);
    expect(sent).toEqual([['replacement', 'fault'], [], [], ['replacement', 'fault']]);
  });

  it('records a replacement on a re-arm or a jump of 30 points, and not before', () => {
    expect(run([reading({ percent: 60 })]).state.replacedAt).toBeNull();
    expect(run([reading({ percent: 20 }), reading({ percent: 25 })]).state.replacedAt).toBe(NOW);
    expect(run([reading({ percent: 40 }), reading({ percent: 70 })]).state.replacedAt).toBe(NOW);
    expect(run([reading({ percent: 40 }), reading({ percent: 69 })]).state.replacedAt).toBeNull();
    expect(run([reading({ replacementNeeded: true }), reading({ replacementNeeded: false })]).state.replacedAt).toBe(
      NOW,
    );
  });

  it('accepts levels with 0 < critical < warning ≤ 100 only', () => {
    expect(validLevels({ warningPercent: 20, criticalPercent: 10 })).toBe(true);
    expect(validLevels({ warningPercent: 100, criticalPercent: 99 })).toBe(true);
    expect(validLevels({ warningPercent: 10, criticalPercent: 10 })).toBe(false);
    expect(validLevels({ warningPercent: 20, criticalPercent: 0 })).toBe(false);
    expect(validLevels({ warningPercent: 101, criticalPercent: 10 })).toBe(false);
    expect(validLevels({ warningPercent: 20.5, criticalPercent: 10 })).toBe(false);
  });
});
