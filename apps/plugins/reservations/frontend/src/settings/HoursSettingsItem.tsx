import { SettingsItem } from './SettingsItem';
import { BookableHoursEditor } from './BookableHoursEditor';

const FIELDS = ['bookableHours'] as const;

/** The weekly hours in which the resource can be booked. */
export function HoursSettingsItem({ resourceId }: Readonly<{ resourceId: number }>) {
  return (
    <SettingsItem resourceId={resourceId} fields={FIELDS} testId="reservations-settings-hours">
      {({ values, set, errors }) => (
        <BookableHoursEditor
          value={values.bookableHours}
          onChange={(hours) => set('bookableHours', hours)}
          errors={errors}
        />
      )}
    </SettingsItem>
  );
}
