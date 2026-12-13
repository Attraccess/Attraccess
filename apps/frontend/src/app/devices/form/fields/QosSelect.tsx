import { useFormTranslations } from '../useFormTranslations';
import { SelectInput } from './SelectInput';

const DEFAULT = 'default';

interface QosSelectProps {
  path: string;
  value: number | null;
  onChange: (qos: number | null) => void;
}

export function QosSelect({ path, value, onChange }: Readonly<QosSelectProps>) {
  const { t } = useFormTranslations();
  return (
    <SelectInput
      path={path}
      label={t('qos.label')}
      value={value === null ? DEFAULT : String(value)}
      items={[DEFAULT, '0', '1', '2'].map((key) => ({ key, label: t(`qos.${key}`) }))}
      onChange={(key) => onChange(key === DEFAULT ? null : Number(key))}
    />
  );
}
