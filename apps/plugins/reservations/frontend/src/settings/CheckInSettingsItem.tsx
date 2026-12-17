import { useReservationsTranslations } from '../i18n';
import { NumberFields, type NumericField } from './NumberFields';
import { SettingsItem } from './SettingsItem';

const FIELDS = [
  'confirmWindowMinutes',
  'checkInGraceMinutes',
  'earlyCheckInMinutes',
  'handoverReminderMinutes',
] as const satisfies readonly NumericField[];

/** Opening a door is no session, so its bookings need no check-in. */
const DOOR_HIDDEN: readonly NumericField[] = ['checkInGraceMinutes', 'earlyCheckInMinutes'];

/** Confirm window, check-in grace and early check-in, and the handover reminder. */
export function CheckInSettingsItem({ resourceId, title }: Readonly<{ resourceId: number; title?: string }>) {
  const { t } = useReservationsTranslations();
  return (
    <SettingsItem resourceId={resourceId} title={title} fields={FIELDS} testId="reservations-settings-check-in">
      {({ values, set, errors, isDoor }) => (
        <NumberFields
          fields={isDoor ? FIELDS.filter((field) => !DOOR_HIDDEN.includes(field)) : FIELDS}
          values={values}
          errors={errors}
          onChange={set}
          note={isDoor ? t('settings.doorCheckIn') : undefined}
        />
      )}
    </SettingsItem>
  );
}
