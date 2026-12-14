import { eventually } from './alerting-stack.test-fixture';
import { CRASH, POWER_ON, SLOW, hasState, reports, useResetReportStack } from './reset-report-alerts.test-fixture';

describe('the crash/watchdog alert from Pending through Firing and back (real Prometheus and Grafana)', () => {
  const { stack, state, notified } = useResetReportStack();

  it('goes Pending then Firing for four crash/watchdog reports, naming readers and reasons', async () => {
    await stack().setReports([...reports(1, 'PANIC', 2), ...reports(2, 'TASK_WDT', 2)]);
    const pending = await eventually(state(CRASH), hasState('Pending'), 60 * SLOW);
    expect(pending?.description).toContain('Door (#1): PANIC x2; Laser (#2): TASK_WDT x2');
    expect(notified(CRASH, 'firing')).toHaveLength(0);

    await eventually(state(CRASH), hasState('Alerting'), 120 * SLOW);
    await eventually(
      async () => notified(CRASH, 'firing'),
      (n) => n.length > 0,
      60 * SLOW,
    );
    const message = notified(CRASH, 'firing')[0].message;
    expect(message).toContain('four or more');
    expect(message).toContain('4 crash or watchdog reset reports');
    expect(message).toContain('Door (#1): PANIC x2; Laser (#2): TASK_WDT x2');
    expect(notified(CRASH, 'firing')[0].title).toContain('FIRING');
    expect((await state(POWER_ON)())?.state).toBe('Normal');
  });

  // The next scenarios continue from the Alerting state the previous one left behind.
  it('keeps the same wait when the contributing readers change', async () => {
    const before = await state(CRASH)();
    expect(before?.state).toBe('Alerting');
    await stack().setReports([...reports(3, 'WDT', 2), ...reports(1, 'INT_WDT', 2)]);
    const after = await eventually(state(CRASH), (i) => !!i?.description.includes('Gate (#3): WDT x2'), 60 * SLOW);
    expect(after?.state).toBe('Alerting');
    expect(after?.activeAt).toBe(before?.activeAt);
  });

  it('returns to Normal at three and starts a fresh wait on return to four', async () => {
    const firstActiveAt = (await state(CRASH)())?.activeAt;
    await stack().setReports(reports(1, 'PANIC', 3));
    await eventually(state(CRASH), hasState('Normal'), 60 * SLOW);
    await eventually(
      async () => notified(CRASH, 'resolved'),
      (n) => n.length > 0,
      60 * SLOW,
    );

    await stack().setReports(reports(1, 'PANIC', 4));
    const pending = await eventually(state(CRASH), hasState('Pending'), 60 * SLOW);
    expect(Date.parse(pending?.activeAt ?? '')).toBeGreaterThan(Date.parse(firstActiveAt ?? ''));
    const resolved = notified(CRASH, 'resolved')[0].message;
    expect(resolved).toContain('3 crash or watchdog reset reports');
    expect(resolved).toContain('fires at four or more');

    // Leave a quiet state for the power-on scenario.
    await stack().setReports([]);
    await eventually(state(CRASH), hasState('Normal'), 60 * SLOW);
  });
});
