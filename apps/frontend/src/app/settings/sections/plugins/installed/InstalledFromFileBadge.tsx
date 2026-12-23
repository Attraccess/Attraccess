import { Chip, Tooltip, TooltipContent, TooltipTrigger } from '@heroui/react';
import { usePluginsTranslations } from '../usePluginsTranslations';

/** For a plugin without a registry record: its origin is unknown, so it is neither official nor community. */
export function InstalledFromFileBadge() {
  const { t } = usePluginsTranslations();
  return (
    <Tooltip>
      <TooltipTrigger tabIndex={0}>
        <Chip variant="soft" color="default" className="whitespace-nowrap" data-cy="plugin-installed-from-file">
          {t('installedFromFile.label')}
        </Chip>
      </TooltipTrigger>
      <TooltipContent>{t('installedFromFile.tooltip')}</TooltipContent>
    </Tooltip>
  );
}
