import { Button, Chip, Heading, Separator } from '@heroui/react';
import type { Permissions } from '../types';
import { t } from '../translate';

interface Props {
  perms: Permissions | null;
  onGrant: () => void;
}

export function PermissionsStep({ perms, onGrant }: Props) {
  return (
    <>
      <div>
        <Heading>{t('permissions.title')}</Heading>
        <p className="text-sm leading-5 text-muted">{t('permissions.description')}</p>
      </div>
      <div className="flex items-center justify-between gap-4 py-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium">{t('permissions.accessibility')}</p>
          <p className="text-fg-muted text-xs mt-0.5">{t('permissions.accessibilityDescription')}</p>
        </div>
        {perms?.accessibility ? (
          <Chip color="success" variant="soft" size="sm" className="shrink-0">
            {t('permissions.granted')}
          </Chip>
        ) : (
          <Button size="sm" variant="primary" onPress={onGrant} className="shrink-0">
            {t('permissions.grant')}
          </Button>
        )}
      </div>
      <Separator />
      {!perms?.accessibility && <p className="text-fg-muted text-xs">{t('permissions.hint')}</p>}
    </>
  );
}
