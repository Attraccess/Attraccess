import { DateTimeDisplay, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Fact } from '../Fact';
import { useMatterTranslations } from '../i18n';
import type { NodeHealthView } from './api';
import { HealthChip } from './HealthChip';

const seconds = (ms: number) => Math.round(ms / 1000);

/**
 * The node's health: its state and why, its last sign of life, and the window after which silence counts. A sleeping
 * device is explained as asleep, not offline. A recovery in progress says that events since then may still arrive.
 */
export function HealthSection({ health }: Readonly<{ health: NodeHealthView }>) {
  const { t, tExists } = useMatterTranslations();
  const faultKey = health.fault ? `devices.health.fault.${health.fault.code}` : null;
  return (
    <section
      className="mt:flex mt:flex-col mt:gap-3 mt:rounded-xl mt:border mt:border-separator mt:p-4"
      data-cy="matter-health-section"
    >
      <div className="mt:flex mt:flex-wrap mt:items-center mt:gap-2">
        <h3 className="mt:font-semibold">{t('devices.health.title')}</h3>
        <HealthChip state={health.state} />
      </div>
      <p className="mt:text-sm mt:text-muted" data-cy="matter-health-explanation">
        {t(`devices.health.explanation.${health.state}`)}
      </p>
      {health.fault && (
        <StatusAlert status="danger" title={t('devices.health.faultTitle')} data-cy="matter-health-fault">
          {faultKey && tExists(faultKey) ? t(faultKey) : health.fault.code}
        </StatusAlert>
      )}
      {health.recovering && (
        <StatusAlert status="warning" title={t('devices.health.recoveringTitle')} data-cy="matter-health-recovering">
          {t('devices.health.recoveringText')}
        </StatusAlert>
      )}
      <dl className="mt:grid mt:grid-cols-1 mt:gap-3 mt:text-sm mt:sm:grid-cols-2 mt:md:grid-cols-4">
        {health.reason && (
          <Fact label={t('devices.health.reason')} dataCy="matter-health-reason">
            {tExists(`devices.health.reasons.${health.reason}`)
              ? t(`devices.health.reasons.${health.reason}`)
              : health.reason}
          </Fact>
        )}
        <Fact label={t('devices.health.since')}>{health.since ? <DateTimeDisplay date={health.since} /> : '–'}</Fact>
        <Fact label={t('devices.health.lastContact')} dataCy="matter-health-last-contact">
          {health.lastContactAt ? <DateTimeDisplay date={health.lastContactAt} /> : '–'}
        </Fact>
        <Fact label={t('devices.health.reportInterval')}>
          {health.maxIntervalSec === null ? '–' : t('devices.health.seconds', { count: health.maxIntervalSec })}
        </Fact>
        <Fact label={t('devices.health.silenceWindow')}>
          {health.silenceWindowMs === null
            ? '–'
            : t('devices.health.seconds', { count: seconds(health.silenceWindowMs) })}
        </Fact>
        {health.icd && (
          <Fact label={t('devices.health.icd')} dataCy="matter-health-icd">
            {t(`devices.health.icdMode.${health.icd.operatingMode ?? 'unknown'}`)}
            {health.icd.idleModeDurationSec !== null &&
              ` · ${t('devices.health.idle', { count: health.icd.idleModeDurationSec })}`}
          </Fact>
        )}
        {health.lastRecoveredAt && (
          <Fact label={t('devices.health.lastRecovered')}>
            <DateTimeDisplay date={health.lastRecoveredAt} />
          </Fact>
        )}
      </dl>
    </section>
  );
}
