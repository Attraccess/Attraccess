import { ResourceMaintenanceScheduleTriggerType, UsageDurationUnit } from '@attraccess/application-models';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MaintenanceResourceEvaluation } from '../../resources/maintenances/evaluation/resource-evaluation';
import { readableMaintenanceReason } from './maintenance-reason';

const frontend: { reason: { auto: Record<string, string> } } = JSON.parse(
  readFileSync(join(__dirname, '../../../../frontend/src/components/MaintenanceReasonDisplay/en.json'), 'utf8'),
);

const stored = (key: string, details: Record<string, unknown>) => JSON.stringify({ details, i18nKey: key });

describe('readableMaintenanceReason', () => {
  it.each(Object.entries(frontend.reason.auto))('reads %s the way the web app does', (name, template) => {
    const details = { scheduleName: 'Service', duration: 5, count: 2, scheduleId: 9 };
    const expected = template.replace(/\{\{(\w+)\}\}/g, (_match, key) => String(details[key as keyof typeof details]));

    expect(readableMaintenanceReason(stored(`reason.auto.${name}`, details))).toBe(expected);
  });

  it('reads what the schedule evaluator stores', () => {
    const reason = MaintenanceResourceEvaluation.prototype.buildMaintenanceReasonFromScheduleDefinition.call(
      { durationToMs: () => 0 },
      {
        id: 1,
        name: 'Oil change',
        triggerType: ResourceMaintenanceScheduleTriggerType.USAGE_HOURS,
        usageHoursConfig: { duration: 200, unit: UsageDurationUnit.HOURS },
      } as never,
    );

    expect(readableMaintenanceReason(reason)).toBe('Oil change (200 hours usage reached)');
  });

  it('copes with a schedule without a name', () => {
    expect(readableMaintenanceReason(stored('reason.auto.usageCount', { count: 3 }))).toBe(
      '(3 usage sessions reached)',
    );
  });

  it.each(['Belt change', '', '42', 'null', '{"note":"hand-written"}', stored('reason.auto.unknown', {})])(
    'leaves %p as it is',
    (reason) => {
      expect(readableMaintenanceReason(reason)).toBe(reason);
    },
  );
});
