import { Chip } from '@heroui/react';
import type { ReactNode } from 'react';
import { HEALTH_STATES, type CapabilityValueState, type HealthState } from './api';
import { HealthChip } from './HealthChip';
import { ReachabilityChip } from './ReachabilityChip';
import { useFormatCapabilityValue } from './useFormatCapabilityValue';

const CHARGE_LEVEL_COLOR: Readonly<Record<string, 'warning' | 'danger'>> = { warning: 'warning', critical: 'danger' };

const isHealthState = (value: unknown): value is HealthState => (HEALTH_STATES as readonly unknown[]).includes(value);

/** A battery value that asks for attention: a low or critical charge level, or a battery to replace. */
function attentionColor(profileKey: string, value: CapabilityValueState): 'warning' | 'danger' | null {
  if (profileKey !== 'battery') return null;
  if (value.key === 'chargeLevel' && typeof value.value === 'string') return CHARGE_LEVEL_COLOR[value.value] ?? null;
  if (value.key === 'replacementNeeded' && value.value === true) return 'warning';
  return null;
}

/**
 * The value of one capability row: a health state or reachability as the same chip the node's health shows, a battery
 * value that asks for attention as a coloured chip, anything else (and every unknown value) as text.
 */
export function CapabilityValue({ profileKey, value }: Readonly<{ profileKey: string; value: CapabilityValueState }>) {
  const format = useFormatCapabilityValue();
  const text = format(profileKey, value);
  let content: ReactNode = text;
  if (profileKey === 'health' && value.key === 'state' && isHealthState(value.value)) {
    content = <HealthChip state={value.value} size="sm" />;
  } else if (profileKey === 'reachability' && value.key === 'reachable' && typeof value.value === 'boolean') {
    content = <ReachabilityChip reachable={value.value} size="sm" />;
  } else {
    const color = attentionColor(profileKey, value);
    if (color) {
      content = (
        <Chip size="sm" variant="soft" color={color} data-cy="matter-capability-attention">
          {text}
        </Chip>
      );
    }
  }
  return (
    <span data-cy="matter-capability-value-text" className={value.value === null ? 'mt:text-muted' : undefined}>
      {content}
    </span>
  );
}
