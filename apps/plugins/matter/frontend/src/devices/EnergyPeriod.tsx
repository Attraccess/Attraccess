import { DateTimeDisplay } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import type { CapabilityValueState } from './api';

type Period = NonNullable<CapabilityValueState['period']>;

/** Epoch seconds (matter.js already converts the Matter epoch) or system time in ms, whichever the device sent. */
const momentOf = (seconds: number | null, systimeMs: number | null): number | null =>
  seconds !== null ? seconds * 1000 : systimeMs;

/** The period a periodic energy value covers: "per period, <start> – <end>", or just "per period" without times. */
export function EnergyPeriod({ period }: Readonly<{ period: Period | null | undefined }>) {
  const { t } = useMatterTranslations();
  const start = period ? momentOf(period.startTimestamp, period.startSystime) : null;
  const end = period ? momentOf(period.endTimestamp, period.endSystime) : null;
  return (
    <span className="mt:text-muted" data-cy="matter-capability-period">
      {t('devices.capabilities.periodic')}
      {start !== null && (
        <>
          {', '}
          <DateTimeDisplay date={start} />
        </>
      )}
      {end !== null && (
        <>
          {' – '}
          <DateTimeDisplay date={end} />
        </>
      )}
    </span>
  );
}
