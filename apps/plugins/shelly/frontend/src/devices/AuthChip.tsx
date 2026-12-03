import { Chip } from '@heroui/react';
import type { ShellyDevice } from '../api';
import { useShellyTranslations } from '../i18n';

type ChipColor = 'success' | 'warning' | 'danger' | 'default';

/** Auth column: whether the device needs a password and, if it does, whether Attraccess has a working one stored. */
function describe({ authState, adminPasswordState }: Pick<ShellyDevice, 'authState' | 'adminPasswordState'>): {
  key: string;
  color: ChipColor;
} {
  if (authState === 'none') return { key: 'auth.none', color: 'success' };
  if (authState === 'unknown') return { key: 'auth.unknown', color: 'default' };
  if (adminPasswordState === 'stored') return { key: 'auth.passwordStored', color: 'success' };
  if (adminPasswordState === 'rejected') return { key: 'auth.passwordRejected', color: 'danger' };
  return { key: 'auth.passwordMissing', color: 'warning' };
}

export function AuthChip({ device }: { device: Pick<ShellyDevice, 'id' | 'authState' | 'adminPasswordState'> }) {
  const { t } = useShellyTranslations();
  const { key, color } = describe(device);
  return (
    <Chip
      variant="soft"
      color={color}
      size="sm"
      className="sh:whitespace-nowrap"
      data-cy={`shelly-device-auth-state-${device.id}`}
    >
      {t(key)}
    </Chip>
  );
}
