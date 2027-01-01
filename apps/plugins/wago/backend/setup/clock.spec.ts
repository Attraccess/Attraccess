import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLOCK_INSPECTION_SCRIPT, CLOCK_LIMITS, syncClock } from './clock';

const host = Date.parse('2026-09-06T18:00:00Z');
const epoch = host / 1000;
const oldEpoch = Date.parse('2022-06-05T13:44:02Z') / 1000;
const boot = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const output = (time = oldEpoch, tool = 'supported', uptime = '100.00', id = boot) =>
  `epoch=${time}\nuptime=${uptime}\nboot=${id}\ntool=${tool}\n`;

describe('source-backed commissioning clock gate (mocked transport only)', () => {
  const sync = (execute: jest.Mock, now = () => host, monotonic = () => 0) => syncClock(execute, now, monotonic);

  it('inspects without a mutator and leaves an aligned clock alone, also when the mutator is unsupported', async () => {
    const execute = jest.fn().mockResolvedValue(output(epoch, 'unsupported'));
    await expect(sync(execute)).resolves.toBeUndefined();
    expect(execute.mock.calls).toEqual([[CLOCK_INSPECTION_SCRIPT, CLOCK_LIMITS]]);
    expect(CLOCK_INSPECTION_SCRIPT).not.toContain('type=utc');
  });

  it('rejects unsupported tool before mutation', async () => {
    const execute = jest.fn().mockResolvedValue(output(oldEpoch, 'unsupported'));
    await expect(sync(execute)).rejects.toThrow('Unsupported controller clock tool');
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('uses the exact source-pinned vendor UTC arguments and verifies a fresh postcondition', async () => {
    const execute = jest
      .fn()
      .mockResolvedValueOnce(output())
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce(output(epoch));
    await expect(sync(execute)).resolves.toBeUndefined();
    expect(execute).toHaveBeenCalledTimes(3);
    const script: string = execute.mock.calls[1][0];
    expect(script).toContain('b230f853745ced8f772579093b55af24826986378dcf4926cef67ae95c31d7c5');
    expect(script).toContain('timeout -s KILL 10 /etc/config-tools/config_clock type=utc "time=$time" "date=$date"');
    expect(script).toContain('0) time=18:00:00; date=06.09.2026;;');
    expect(script).toContain('30) time=18:00:30; date=06.09.2026;;');
    expect(script).toContain(`test "$(cat /proc/sys/kernel/random/boot_id)" = '${boot}'`);
    expect(execute.mock.calls[2][0]).toBe(CLOCK_INSPECTION_SCRIPT);
    expect(execute.mock.calls.every((call) => call[1] === CLOCK_LIMITS)).toBe(true);

    // Execute ONLY the arithmetic guard with fixture values. No proc, clock,
    // vendor tool, networking or device commands are executed by this test.
    const guard = script
      .slice(script.indexOf('elapsed='), script.indexOf('umask 077'))
      .replace('current=$(/bin/date -u +%s)', 'current=$2');
    const allowed = (uptime: number, current: number) =>
      spawnSync('sh', ['-c', `set -eu; uptime=$1; ${guard}`, 'fixture', String(uptime), String(current)]).status === 0;
    expect(allowed(100, oldEpoch)).toBe(true);
    expect(allowed(130, oldEpoch + 30)).toBe(true);
    expect(allowed(131, oldEpoch + 31)).toBe(false);
    expect(allowed(99, oldEpoch)).toBe(false);
    expect(allowed(100, epoch)).toBe(false); // replay after successful correction
    expect(allowed(100, oldEpoch + 3)).toBe(false); // independently changed clock
    const directory = mkdtempSync(join(tmpdir(), 'wago-clock-nonce-test-'));
    try {
      const marker = script.match(/^mkdir \/run\/(attraccess-wago-clock-[a-f0-9]{32})$/m)?.[1];
      expect(marker).toBeDefined();
      if (!marker) throw new Error('Missing one-shot clock marker');
      // Only the exclusive mkdir primitive is tested on an isolated local fixture.
      // Consuming the same attempt twice fails even if the vendor changed no time.
      const consume = `mkdir '${join(directory, marker)}'`;
      expect(spawnSync('sh', ['-c', `${consume} && ! ${consume}`]).status).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each(['stale', 'reboot', 'uptime', 'failed'])('blocks %s correction postcondition', async (failure) => {
    const execute = jest.fn().mockResolvedValueOnce(output());
    if (failure === 'failed') execute.mockRejectedValueOnce(new Error('vendor failed'));
    else
      execute
        .mockResolvedValueOnce('')
        .mockResolvedValueOnce(
          output(
            failure === 'stale' ? oldEpoch : epoch,
            'supported',
            failure === 'uptime' ? '99.00' : '100.00',
            failure === 'reboot' ? boot.replace('aaaa', 'ffff') : boot,
          ),
        );
    await expect(sync(execute)).rejects.toThrow();
  });

  /** Each inspection takes the next duration and answers with `skew` seconds ahead of the host when it started. */
  const slow = (durations: number[], skew: number) => {
    let elapsed = 0;
    const execute = jest.fn().mockImplementation(async () => {
      const started = elapsed;
      elapsed += durations.shift() ?? 0;
      return output(epoch + Math.floor(started / 1000) + skew);
    });
    return {
      execute,
      run: () =>
        sync(
          execute,
          () => host + elapsed,
          () => elapsed,
        ),
    };
  };

  it('does not admit an ahead clock hidden by response latency, nor correct it from such an answer', async () => {
    const { execute, run } = slow([20_000, 20_000, 20_000], 20);
    await expect(run()).rejects.toThrow('too slowly');
    expect(execute.mock.calls).toEqual(Array(3).fill([CLOCK_INSPECTION_SCRIPT, CLOCK_LIMITS]));
  });

  it('reads the clock again after a slow answer', async () => {
    const { execute, run } = slow([4001, 30_001, 100], 0);
    await expect(run()).resolves.toBeUndefined();
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it('includes observation uncertainty rather than claiming the midpoint is exact', async () => {
    // Three seconds ahead of the midpoint, but the answer took four: that is not within the tolerance of five.
    const { execute, run } = slow([4000], 5);
    await expect(run()).rejects.toThrow();
    expect(execute.mock.calls[1][0]).toContain('type=utc');
  });

  it('advances the allowlisted UTC date across midnight without accepting unbounded elapsed time', async () => {
    const midnight = Date.parse('2026-12-31T23:59:50Z');
    const execute = jest
      .fn()
      .mockResolvedValueOnce(output())
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce(output(midnight / 1000));
    await sync(execute, () => midnight);
    expect(execute.mock.calls[1][0]).toContain('10) time=00:00:00; date=01.01.2027;;');
    expect(execute.mock.calls[1][0]).toContain('30) time=00:00:20; date=01.01.2027;;');
    expect(execute.mock.calls[1][0]).not.toContain('31) time=');
  });

  it.each([
    'epoch=NaN\n',
    output().replace('1654436642', '9999999999'),
    output().replace(boot, '$(id)'),
    output() + 'epoch=123\n',
  ])('rejects malformed observation %s', async (invalid) => {
    const execute = jest.fn().mockResolvedValue(invalid);
    await expect(sync(execute)).rejects.toThrow();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it.each([NaN, Infinity, Date.parse('2039-01-01'), Date.parse('2019-01-01')])(
    'rejects invalid host epoch %s',
    async (invalid) => {
      await expect(sync(jest.fn().mockResolvedValue(output()), () => invalid)).rejects.toThrow();
    },
  );

  it('rejects excessive skew', async () => {
    await expect(
      sync(jest.fn().mockResolvedValue(output(Date.parse('2020-01-01') / 1000)), () => Date.parse('2037-01-01')),
    ).rejects.toThrow('ten-year');
  });

  it('rejects an application clock that jumps before mutation', async () => {
    let offset = 0;
    const execute = jest.fn().mockImplementation(async () => {
      offset = 2000;
      return output();
    });
    await expect(sync(execute, () => host + offset)).rejects.toThrow('application clock changed');
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('rejects an application clock that jumps during the correction', async () => {
    let offset = 0;
    const execute = jest.fn(async (script: string) => {
      if (script !== CLOCK_INSPECTION_SCRIPT) offset = 10_000;
      return output(offset ? epoch + 10 : oldEpoch);
    });
    await expect(sync(execute, () => host + offset)).rejects.toThrow('application clock changed');
  });
});
