import { Button } from '@attraccess/plugins-frontend-ui';
import { Tooltip } from '@heroui/react';
import { CircleHelpIcon } from 'lucide-react';
import { useShellyTranslations } from '../i18n';

/** Flows know a device by its hardware ID, which it names only when it answers. */
export function IdentityUnknownIndicator() {
  const { t } = useShellyTranslations();
  return (
    <Tooltip>
      <Tooltip.Trigger>
        <Button
          variant="ghost"
          size="sm"
          isIconOnly
          aria-label={t('devices.identityUnknown')}
          className="sh:h-6 sh:w-6 sh:min-w-6 sh:text-warning"
          data-cy="shelly-device-identity-unknown"
        >
          <CircleHelpIcon className="sh:h-4 sh:w-4" />
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content>{t('devices.identityUnknown')}</Tooltip.Content>
    </Tooltip>
  );
}
