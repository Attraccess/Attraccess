import { NumberFields, type NumericField } from './NumberFields';
import { SettingsItem } from './SettingsItem';

const FIELDS = [
  'bufferBeforeMinutes',
  'bufferAfterMinutes',
  'maxActiveBookingsPerUser',
] as const satisfies readonly NumericField[];

/** Buffers around bookings and the number of active bookings per person. */
export function LimitsSettingsItem({ resourceId }: Readonly<{ resourceId: number }>) {
  return (
    <SettingsItem resourceId={resourceId} fields={FIELDS} testId="reservations-settings-limits">
      {({ values, set, errors }) => <NumberFields fields={FIELDS} values={values} errors={errors} onChange={set} />}
    </SettingsItem>
  );
}
