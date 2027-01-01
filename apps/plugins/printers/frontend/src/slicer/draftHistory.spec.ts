import { describe, expect, it } from 'vitest';
import { DEFAULT_CHOICES, type PlateObject } from '../../../shared/slicer/types';
import { meshesOf, NO_HISTORY, record, stepBack, stepForward } from './draftHistory';

const at = (x: number, meshId = 'm') => ({
  objects: [{ id: 'a', meshId, x } as PlateObject],
  choices: DEFAULT_CHOICES,
});

/** A step that is there. */
const done = <T>(step: T | undefined): T => {
  if (step === undefined) throw new Error('There is no step');
  return step;
};

describe('the history of a draft', () => {
  it('goes back one step at a time and forward again', () => {
    const history = record(record(NO_HISTORY, at(0)), at(1));
    const back = done(stepBack(history, at(2)));
    expect(back.draft).toEqual(at(1));
    const first = done(stepBack(back.history, back.draft));
    expect(first.draft).toEqual(at(0));
    expect(stepBack(first.history, first.draft)).toBeUndefined();
    const again = done(stepForward(first.history, first.draft));
    expect(again.draft).toEqual(at(1));
    expect(stepForward(again.history, again.draft)?.draft).toEqual(at(2));
  });

  it('takes all changes of one drag back together', () => {
    let history = record(NO_HISTORY, at(0), 'drag:1');
    history = record(history, at(1), 'drag:1');
    history = record(history, at(2), 'drag:2');
    expect(history.past).toEqual([at(0), at(2)]);
  });

  it('starts a new step after going back, and forgets what was taken back', () => {
    const back = done(stepBack(record(NO_HISTORY, at(0), 'drag:1'), at(1)));
    const next = record(back.history, at(0), 'drag:1');
    expect(next).toMatchObject({ past: [at(0)], future: [] });
  });

  it('keeps the last hundred steps and names the models they need', () => {
    let history = NO_HISTORY;
    for (let step = 0; step < 120; step++) history = record(history, at(step, step < 119 ? 'm' : 'n'));
    expect(history.past).toHaveLength(100);
    expect(history.past[0]).toEqual(at(20));
    expect(meshesOf(history)).toEqual(['m', 'n']);
  });
});
