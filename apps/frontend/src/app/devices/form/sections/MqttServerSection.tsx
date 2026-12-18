import { ServerIcon } from 'lucide-react';
import { WithMqttServers } from '../../shared/WithMqttServers';
import { SelectInput } from '../fields/SelectInput';
import { ConnectionTrial } from '../trials/ConnectionTrial';
import { useFormTranslations } from '../useFormTranslations';
import { FormSection } from './FormSection';
import { ListeningLine } from './ListeningLine';

interface MqttServerSectionProps {
  /** Null until one is chosen. */
  serverId: number | null;
  onChange: (serverId: number) => void;
}

/** The one MQTT server an MQTT device is on. The API reports what is wrong with it at `serverId`. */
export function MqttServerSection({ serverId, onChange }: Readonly<MqttServerSectionProps>) {
  const { t } = useFormTranslations();
  return (
    <FormSection icon={<ServerIcon className="size-4" />} title={t('connections.titleMqtt')}>
      <WithMqttServers>
        {(items) => (
          <SelectInput
            path="serverId"
            label={t('connections.server')}
            description={t('connections.serverHint')}
            value={serverId === null ? undefined : String(serverId)}
            items={items}
            onChange={(next) => onChange(Number(next))}
          />
        )}
      </WithMqttServers>
      {serverId !== null && <ListeningLine serverId={serverId} />}
      {/* A result only counts for what was tested. */}
      <ConnectionTrial key={serverId} />
    </FormSection>
  );
}
