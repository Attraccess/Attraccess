import { Select } from '../../../components/select';
import { WithMqttServers } from '../shared/WithMqttServers';

interface ServerSelectProps {
  label: string;
  value: string | undefined;
  onChange: (serverId: string) => void;
  errorMessage?: string;
}

/** The MQTT servers of Attraccess, or the way to the first one. */
export function ServerSelect({ label, value, onChange, errorMessage }: Readonly<ServerSelectProps>) {
  return (
    <WithMqttServers>
      {(items) => (
        <Select
          label={label}
          isRequired
          value={value}
          items={items}
          onChange={onChange}
          isInvalid={errorMessage !== undefined}
          errorMessage={errorMessage}
          data-cy="device-server-select"
        />
      )}
    </WithMqttServers>
  );
}
