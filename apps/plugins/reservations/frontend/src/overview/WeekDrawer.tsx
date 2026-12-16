import { Button, StandardDrawer } from '@attraccess/plugins-frontend-ui';
import { DrawerBody, DrawerCloseTrigger, DrawerFooter, DrawerHeader, DrawerHeading } from '@heroui/react';
import { useReservationsTranslations } from '../i18n';
import type { Availability } from '../lib/types';
import { useIsPhone } from '../lib/useIsPhone';
import { WeekView } from './WeekView';

interface Props {
  resourceId: number;
  availability: Availability;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set when the person may open the booking dialog: the drawer then offers Reserve too. */
  onReserve?: () => void;
}

/** The week timeline behind "Show week": a drawer from the right, from the bottom on a phone. */
export function WeekDrawer({ resourceId, availability, isOpen, onOpenChange, onReserve }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const isPhone = useIsPhone();
  return (
    <StandardDrawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      contentProps={{ placement: isPhone ? 'bottom' : 'right' }}
      dialogProps={{ 'aria-label': t('card.weekTitle'), className: 'md:max-w-3xl' }}
    >
      <DrawerCloseTrigger aria-label={t('common.close')} />
      <DrawerHeader>
        <DrawerHeading>{t('card.weekTitle')}</DrawerHeading>
      </DrawerHeader>
      <DrawerBody>{isOpen && <WeekView resourceId={resourceId} availability={availability} />}</DrawerBody>
      {onReserve && (
        <DrawerFooter>
          <Button variant="primary" onPress={onReserve} data-cy="reservations-week-reserve">
            {t('card.reserve')}
          </Button>
        </DrawerFooter>
      )}
    </StandardDrawer>
  );
}
