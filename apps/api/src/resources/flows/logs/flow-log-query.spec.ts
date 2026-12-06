import { BadRequestException } from '@nestjs/common';
import { liveFlowNames, parseFlowIdFilter } from './flow-log-query';

describe('parseFlowIdFilter', () => {
  it('reads one or several ids and drops repeats', () => {
    expect(parseFlowIdFilter(undefined)).toBeUndefined();
    expect(parseFlowIdFilter('4')).toEqual([4]);
    expect(parseFlowIdFilter(['4', '5', '4'])).toEqual([4, 5]);
  });

  it('answers 400 for ids that are no positive integers and for more than 100 flows', () => {
    expect(() => parseFlowIdFilter(['4', 'x'])).toThrow(BadRequestException);
    expect(() => parseFlowIdFilter(Array.from({ length: 101 }, (_, index) => String(index + 1)))).toThrow(
      BadRequestException,
    );
    expect(parseFlowIdFilter(Array.from({ length: 100 }, (_, index) => String(index + 1)))).toHaveLength(100);
  });
});

describe('liveFlowNames', () => {
  it('reads the names again for a flow it does not know, once', async () => {
    const load = jest.fn(async () => new Map([[1, 'Main flow']]));
    const namesFor = liveFlowNames(load);

    expect((await namesFor(1)).get(1)).toBe('Main flow');
    await namesFor(1);
    expect(load).toHaveBeenCalledTimes(1);

    // A deleted flow: one more read, then never again for that flow.
    await namesFor(9);
    await namesFor(9);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps the names it has when a read fails', async () => {
    const load = jest.fn().mockRejectedValue(new Error('database gone'));
    const namesFor = liveFlowNames(load, new Map([[1, 'Main flow']]));

    await expect(namesFor(2)).resolves.toEqual(new Map([[1, 'Main flow']]));
    // A failed read is not taken as "flow gone": the next entry tries again.
    load.mockResolvedValue(
      new Map([
        [1, 'Main flow'],
        [2, 'Alarm'],
      ]),
    );
    expect((await namesFor(2)).get(2)).toBe('Alarm');
  });
});
