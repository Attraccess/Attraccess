import { Chip } from '@heroui/react';
import type { ReactNode } from 'react';
import { HEALTH_STATES, type CapabilityValueState, type HealthState } from './api';
import { HealthChip } from './HealthChip';
import { ReachabilityChip } from './ReachabilityChip';
import { useFormatCapabilityValue } from './useFormatCapabilityValue';

const isHealthState = (value: unknown): value is HealthState => (HEALTH_STATES as readonly unknown[]).includes(value);

/**
 * How a value stands out, from the manifest: an alarm (smoke, a leak, a jammed lock) or a critical level is danger,
 * a value that asks for attention (a low battery, a door left ajar) a warning.
 */
function standOut(value: CapabilityValueState): { color: 'warning' | 'danger'; cy: string } | null {
  if (value.alarm) return { color: 'danger', cy: 'matter-capability-alarm' };
  if (!value.attention) return null;
  return { color: value.value === 'critical' ? 'danger' : 'warning', cy: 'matter-capability-attention' };
}

/**
 * The value of one capability row: a health state or reachability as the same chip the node's health shows, an alarm or a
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
    const marked = standOut(value);
    if (marked) {
      content = (
        <Chip
          size="sm"
          variant={marked.color === 'danger' ? 'primary' : 'soft'}
          color={marked.color}
          data-cy={marked.cy}
        >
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
