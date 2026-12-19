import { Button } from '@heroui/react';
import { PlayIcon } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { NetworkRestrictedAction } from '@attraccess/application-models';
import { useResourceUsageStartBlocked } from '@attraccess/react-query-client';
import { useNetworkRestriction } from '../../../hooks/useNetworkRestriction';
import { useStartSessionFlow } from '../../resources/usage/components/StartSessionControls/useStartSessionFlow';
import de from './de.json';
import en from './en.json';

/**
 * Start for one machine of the list: the start flow of the resource page (estimate, forms, supervisor, plugin
 * confirmation, balance notice) runs in place, its dialogs open over the dashboard. A plugin's block or a setup that
 * refuses every start disables the button, so the click does not end in a refusal. Inert in the gallery preview.
 */
export function RecentlyUsedStartButton({
  resource,
  isIconOnly,
  isPreview,
  onStarted,
  onStartFailed,
}: Readonly<{
  resource: { id: number; name: string };
  isIconOnly: boolean;
  isPreview: boolean;
  onStarted: () => void;
  onStartFailed: () => void;
}>) {
  const { t } = useTranslations({ en, de });
  const { isRestricted } = useNetworkRestriction();
  const flow = useStartSessionFlow(resource.id, { onStarted, onStartFailed, pollReadiness: false });
  // The server checks every start anyway; this only spares the user a click that cannot work.
  const { data: blocked } = useResourceUsageStartBlocked({ path: { resourceId: resource.id } }, undefined, {
    retry: false,
  });

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        isIconOnly={isIconOnly}
        className={isIconOnly ? 'shrink-0' : 'shrink-0 @max-[18rem]:px-2'}
        aria-label={t('recently-used.startLabel', { name: resource.name })}
        isPending={flow.isStarting}
        isDisabled={isRestricted(NetworkRestrictedAction.UsageStart) || flow.isNotReady || blocked?.blocked === true}
        onPress={isPreview ? undefined : flow.start}
        data-cy="dashboard-recently-used-start"
      >
        <PlayIcon className="w-4 h-4" />
        {!isIconOnly && <span className="@max-[18rem]:sr-only">{t('recently-used.start')}</span>}
      </Button>
      {flow.dialogs}
    </>
  );
}
