import { DateTimeDisplay } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import type { CapabilityValueState } from './api';
import { CapabilityValue } from './CapabilityValue';
import { EnergyPeriod } from './EnergyPeriod';
import { useFormatCapabilityValue } from './useFormatCapabilityValue';

const FRESHNESS_COLOR = { fresh: 'success', stale: 'warning', unknown: 'default' } as const;

/**
 * One value of a capability: label, formatted value and unit, freshness, observation time, faults and counter events.
 * An unknown value already says why it is unknown, so it gets no "no data" freshness chip as well.
 */
export function CapabilityValueRow({
  profileKey,
  value,
}: Readonly<{ profileKey: string; value: CapabilityValueState }>) {
  const { t } = useMatterTranslations();
  const format = useFormatCapabilityValue();
  const showFreshness = value.freshness !== 'fresh' && !(value.value === null && value.freshness === 'unknown');
  return (
    <li
      className="mt:flex mt:flex-wrap mt:items-center mt:gap-x-3 mt:gap-y-1 mt:text-sm"
      data-cy="matter-capability-value"
      data-value-key={value.key}
    >
      <span className="mt:font-medium">{t(value.labelKey)}</span>
      <CapabilityValue profileKey={profileKey} value={value} />
      {value.kind === 'periodic' && <EnergyPeriod period={value.period} />}
      {showFreshness && (
        <Chip
          size="sm"
          variant="soft"
          color={FRESHNESS_COLOR[value.freshness]}
          data-cy={`matter-capability-${value.freshness}`}
        >
          {t(`devices.state.freshness.${value.freshness}`)}
        </Chip>
      )}
      {value.uncertainActuation && (
        <Chip size="sm" variant="soft" color="warning" data-cy="matter-state-uncertain">
          {t('devices.state.uncertain')}
        </Chip>
      )}
      {value.changedWhileUnobserved && (
        <Chip size="sm" variant="soft" color="warning" data-cy="matter-state-unobserved">
          {t('devices.state.changedWhileUnobserved')}
        </Chip>
      )}
      {value.observedAt && (
        <span className="mt:text-muted" data-cy="matter-capability-observed">
          {t('devices.state.observed')}: <DateTimeDisplay date={value.observedAt} />
        </span>
      )}
      {value.counterEvent && (
        <span className="mt:text-muted" data-cy="matter-capability-counter-event">
          {t(`devices.capabilities.counterEvent.${value.counterEvent.kind}`, {
            previous:
              value.counterEvent.previousValue === null
                ? '–'
                : format(profileKey, { ...value, value: value.counterEvent.previousValue, unknownReason: null }),
          })}{' '}
          <DateTimeDisplay date={value.counterEvent.at} />
        </span>
      )}
      {value.fault && (
        <span className="mt:text-danger" data-cy="matter-capability-fault">
          {t('devices.state.fault', { message: value.fault.message })}
        </span>
      )}
    </li>
  );
}
