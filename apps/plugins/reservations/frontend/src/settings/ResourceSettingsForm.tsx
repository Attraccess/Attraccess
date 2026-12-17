import { BookingSettingsItem } from './BookingSettingsItem';
import { CheckInSettingsItem } from './CheckInSettingsItem';
import { HoursSettingsItem } from './HoursSettingsItem';
import { LimitsSettingsItem } from './LimitsSettingsItem';
import { RulesSettingsItem } from './RulesSettingsItem';

/**
 * Every reservation setting in one stack, for hosts that do not know `settingsItems`. Each part saves on its own,
 * like the entries of the settings directory.
 */
export function ResourceSettingsForm({ resourceId }: Readonly<{ resourceId: number }>) {
  return (
    <div className="rv:flex rv:flex-col rv:gap-8" data-cy="reservations-settings">
      <BookingSettingsItem resourceId={resourceId} />
      <RulesSettingsItem resourceId={resourceId} />
      <LimitsSettingsItem resourceId={resourceId} />
      <CheckInSettingsItem resourceId={resourceId} />
      <HoursSettingsItem resourceId={resourceId} />
    </div>
  );
}
