import { useMqttServersGetAll } from '@attraccess/react-query-client';
import { Link } from 'react-router-dom';
import { Select } from '../../../components/select';
import { useStartTranslations } from './useStartTranslations';

interface ServerSelectProps {
  label: string;
  value: string | undefined;
  onChange: (serverId: string) => void;
  errorMessage?: string;
}

/** The MQTT servers of Attraccess, or the way to the first one. */
export function ServerSelect({ label, value, onChange, errorMessage }: Readonly<ServerSelectProps>) {
  const { t } = useStartTranslations();
  const { data: servers } = useMqttServersGetAll();
  if (servers?.length === 0) {
    return (
      <p className="text-sm" data-cy="device-no-mqtt-servers">
        {t('find.noServers')}{' '}
        <Link to="/devices/mqtt/servers" className="text-accent hover:underline">
          {t('find.addServer')}
        </Link>
      </p>
    );
  }
  return (
    <Select
      label={label}
      isRequired
      value={value}
      items={(servers ?? []).map(({ id, name }) => ({ key: String(id), label: name }))}
      onChange={onChange}
      isInvalid={errorMessage !== undefined}
      errorMessage={errorMessage}
      data-cy="device-server-select"
    />
  );
}
