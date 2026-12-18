import { useDeviceForm } from '../DeviceFormContext';
import type { DraftHttpConnection } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import { SelectInput } from './SelectInput';
import { useConnectionNames } from './useConnectionNames';

// No key of a connection starts like this.
const NONE = '-';

interface HttpConnectionSelectProps {
  path: string;
  value: string | null;
  /** Null: a full address of its own. */
  onChange: (connectionId: string | null) => void;
}

/** Which address of the device a request goes to. Only there when the device has more than one. */
export function HttpConnectionSelect({ path, value, onChange }: Readonly<HttpConnectionSelectProps>) {
  const { t } = useFormTranslations();
  const { draft } = useDeviceForm();
  const nameOf = useConnectionNames();
  const offered = draft.connections.filter(
    (connection): connection is DraftHttpConnection => connection.kind === 'http',
  );
  if (offered.length < 2) return null;
  return (
    <SelectInput
      path={path}
      label={t('http.connection')}
      value={value ?? NONE}
      items={[
        ...offered.map((connection) => ({ key: connection.id, label: nameOf(connection) })),
        { key: NONE, label: t('http.noConnection') },
      ]}
      onChange={(key) => onChange(key === NONE ? null : key)}
    />
  );
}
