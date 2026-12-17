import { useReservationsTranslations } from '../i18n';
import { BookingSettingsItem } from './BookingSettingsItem';
import { CheckInSettingsItem } from './CheckInSettingsItem';
import { HoursSettingsItem } from './HoursSettingsItem';
import { LimitsSettingsItem } from './LimitsSettingsItem';
import { RulesSettingsItem } from './RulesSettingsItem';

/**
 * Every reservation setting in one stack, for hosts that do not know `settingsItems`. Each part has the heading of its
 * settings directory entry and saves on its own, like the entries.
 */
export function ResourceSettingsForm({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useReservationsTranslations();
  return (
    <div className="rv:flex rv:flex-col rv:gap-8" data-cy="reservations-settings">
      <BookingSettingsItem resourceId={resourceId} title={t('settingsItems.booking.title')} />
      <RulesSettingsItem resourceId={resourceId} title={t('settingsItems.rules.title')} />
      <LimitsSettingsItem resourceId={resourceId} title={t('settingsItems.limits.title')} />
      <CheckInSettingsItem resourceId={resourceId} title={t('settingsItems.checkIn.title')} />
      <HoursSettingsItem resourceId={resourceId} title={t('settingsItems.hours.title')} />
    </div>
  );
}
