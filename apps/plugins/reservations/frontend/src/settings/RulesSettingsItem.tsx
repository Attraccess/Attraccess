import { NumberFields, type NumericField } from './NumberFields';
import { SettingsItem } from './SettingsItem';

const FIELDS = [
  'timeStepMinutes',
  'minDurationMinutes',
  'maxDurationMinutes',
  'maxAdvanceDays',
  'minLeadMinutes',
] as const satisfies readonly NumericField[];

/** Time step, shortest and longest booking, how far ahead and how late one may book. */
export function RulesSettingsItem({ resourceId, title }: Readonly<{ resourceId: number; title?: string }>) {
  return (
    <SettingsItem resourceId={resourceId} title={title} fields={FIELDS} testId="reservations-settings-rules">
      {({ values, set, errors }) => <NumberFields fields={FIELDS} values={values} errors={errors} onChange={set} />}
    </SettingsItem>
  );
}
