import { useNumberFormatter } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { BatteryFullIcon, BatteryLowIcon, BatteryWarningIcon } from 'lucide-react';
import { useMatterTranslations } from '../i18n';
import type { BatteryOverviewRow } from './api';

const PERCENT: Intl.NumberFormatOptions = { style: 'unit', unit: 'percent', maximumFractionDigits: 0 };

/**
 * A battery's charge as a chip: its percentage, else its level, else "unknown" (never 0). Red when critical; yellow when
 * it asks for attention otherwise (low, to replace, a charging fault), like the device page.
 */
export function BatteryChip({ battery }: Readonly<{ battery: BatteryOverviewRow }>) {
  const { t } = useMatterTranslations();
  const formatPercent = useNumberFormatter(PERCENT);
  const critical = battery.chargeLevel === 'critical';
  const color = critical ? 'danger' : battery.attention ? 'warning' : 'default';
  const Icon = critical ? BatteryWarningIcon : battery.attention ? BatteryLowIcon : BatteryFullIcon;
  let text = t('batteries.unknown');
  if (battery.percent !== null) text = formatPercent(battery.percent);
  else if (battery.chargeLevel) text = t(`profiles.enum.${battery.chargeLevel}`);
  return (
    <Chip size="sm" variant="soft" color={color} data-cy="matter-battery-chip" data-attention={battery.attention}>
      <Icon className="mt:h-3.5 mt:w-3.5" aria-hidden />
      <span>{t('batteries.chip', { charge: text })}</span>
    </Chip>
  );
}
