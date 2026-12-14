import { eventually } from './alerting-stack.test-fixture';
import { CRASH, POWER_ON, SLOW, reports, useResetReportStack } from './reset-report-alerts.test-fixture';

describe('the power-on reset warning (real Prometheus and Grafana)', () => {
  const { stack, state, notified } = useResetReportStack();

  it('sends only the power-on warning, with restart wording', async () => {
    const crashFirings = notified(CRASH, 'firing').length;
    await stack().setReports(reports(2, 'POWERON', 4));
    await eventually(
      async () => notified(POWER_ON, 'firing'),
      (n) => n.length > 0,
      180 * SLOW,
    );
    const { title, message } = notified(POWER_ON, 'firing')[0];
    expect(message).toContain('4 power-on reset reports');
    expect(message).toContain('does not confirm a reader fault');
    expect(message).toContain('Laser (#2): POWERON x4');
    expect(`${title}\n${message}`).not.toMatch(/crash/i);
    expect((await state(CRASH)())?.state).toBe('Normal');
    expect(notified(CRASH, 'firing')).toHaveLength(crashFirings);
  });
});
