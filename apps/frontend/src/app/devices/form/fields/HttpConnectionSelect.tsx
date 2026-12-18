import { useFormTranslations } from '../useFormTranslations';
import { useHttpConnections } from './HttpConnectionsContext';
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

/**
 * Which address of the device a request goes to, or a full address of its own. Only there when the device has an
 * address: a request without one always has its full address.
 */
export function HttpConnectionSelect({ path, value, onChange }: Readonly<HttpConnectionSelectProps>) {
  const { t } = useFormTranslations();
  const connections = useHttpConnections();
  const nameOf = useConnectionNames();
  if (connections.length === 0) return null;
  return (
    <SelectInput
      path={path}
      label={t('http.connection')}
      value={value ?? NONE}
      items={[
        ...connections.map((connection) => ({ key: connection.id, label: nameOf(connection) })),
        { key: NONE, label: t('http.noConnection') },
      ]}
      onChange={(key) => onChange(key === NONE ? null : key)}
    />
  );
}
