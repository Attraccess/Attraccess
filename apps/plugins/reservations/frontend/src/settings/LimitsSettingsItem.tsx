import { NumberFields, type NumericField } from './NumberFields';
import { SettingsItem } from './SettingsItem';

const FIELDS = [
  'bufferBeforeMinutes',
  'bufferAfterMinutes',
  'maxActiveBookingsPerUser',
] as const satisfies readonly NumericField[];

/** Buffers around bookings and the number of active bookings per person. */
export function LimitsSettingsItem({ resourceId, title }: Readonly<{ resourceId: number; title?: string }>) {
  return (
    <SettingsItem resourceId={resourceId} title={title} fields={FIELDS} testId="reservations-settings-limits">
      {({ values, set, errors }) => <NumberFields fields={FIELDS} values={values} errors={errors} onChange={set} />}
    </SettingsItem>
  );
}
