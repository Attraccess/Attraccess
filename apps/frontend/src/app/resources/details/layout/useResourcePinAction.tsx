import { PageAction, useTranslations } from '@attraccess/plugins-frontend-ui';
import { DashboardPinOperationKind } from '@attraccess/react-query-client';
import { StarIcon, StarOffIcon } from 'lucide-react';
import { useToastMessage } from '../../../../components/toastProvider';
import de from '../../../dashboard/de.json';
import en from '../../../dashboard/en.json';
import { pinKey, useDashboardPins, useUpdateDashboardPins } from '../../../dashboard/pins';
import { resourcePinTarget } from '../../../dashboard/pinTarget';

/** "Pin to dashboard" as an entry of the resource page's ⋮ menu. */
export function useResourcePinAction(resourceId: number): PageAction {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const { data: pins } = useDashboardPins();
  const { mutate, isPending } = useUpdateDashboardPins();
  const item = resourcePinTarget(resourceId);
  const isPinned = !!pins?.some((pin) => pinKey(pin) === pinKey(item));

  return {
    key: 'pin',
    label: isPinned ? t('pin.remove') : t('pin.add'),
    icon: isPinned ? <StarOffIcon className="w-4 h-4" /> : <StarIcon className="w-4 h-4" />,
    // Not offered until the pins have loaded, so a failed load cannot overwrite stored pins.
    isHidden: !pins,
    onPress: () => {
      if (isPending) return;
      mutate(
        { body: { kind: isPinned ? DashboardPinOperationKind.REMOVE : DashboardPinOperationKind.ADD, item } },
        { onError: () => toast.error({ title: t('pin.saveError') }) },
      );
    },
    dataCy: 'dashboard-pin-toggle',
  };
}
