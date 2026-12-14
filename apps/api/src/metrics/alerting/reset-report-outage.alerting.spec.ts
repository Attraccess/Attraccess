import { eventually } from './alerting-stack.test-fixture';
import { SLOW, useResetReportStack } from './reset-report-alerts.test-fixture';

describe('reset-report metrics during a database failure (real Prometheus and Grafana)', () => {
  const { stack, notified } = useResetReportStack();

  // A database failure must surface as an outage, not as zero reports. The database stays broken, so it has a stack of its own.
  it('reports a database failure through the availability alerts', async () => {
    await stack().breakDatabase();
    await eventually(
      () => stack().targetsUp(),
      (up) => up === 0,
      60 * SLOW,
    );
    // AttractapServiceDown keeps its shipped 2m wait; ScrapeFailures uses the shortened wait.
    for (const alertname of ['AttractapServiceDown', 'ScrapeFailures']) {
      await eventually(
        async () => notified(alertname, 'firing'),
        (n) => n.length > 0,
        240 * SLOW,
      );
    }
  });
});
