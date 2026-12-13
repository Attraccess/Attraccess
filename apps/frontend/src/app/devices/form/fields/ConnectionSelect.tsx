import { useDeviceForm } from '../DeviceFormContext';
import type { DraftConnection } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import { SelectInput } from './SelectInput';
import { useConnectionNames } from './useConnectionNames';

// No key of a connection starts like this.
const NONE = '-';

interface ConnectionSelectProps {
  path: string;
  value: string | null;
  /** Null: without a connection. */
  onChange: (connection: DraftConnection | null) => void;
  /** Only MQTT can do it. */
  isMqttOnly?: boolean;
}

/** Which connection something goes over. Choosing one of another kind changes what else has to be entered. */
export function ConnectionSelect({ path, value, onChange, isMqttOnly }: Readonly<ConnectionSelectProps>) {
  const { t } = useFormTranslations();
  const { draft } = useDeviceForm();
  const nameOf = useConnectionNames();
  const offered = draft.connections.filter(({ kind }) => !isMqttOnly || kind === 'mqtt');
  return (
    <SelectInput
      path={path}
      label={t('http.connection')}
      value={value ?? NONE}
      items={[
        ...offered.map((connection) => ({ key: connection.id, label: nameOf(connection) })),
        ...(isMqttOnly ? [] : [{ key: NONE, label: t('http.noConnection') }]),
      ]}
      onChange={(key) => onChange(offered.find(({ id }) => id === key) ?? null)}
    />
  );
}
