import { Button } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { ServerSelect } from './ServerSelect';
import { useStartTranslations } from './useStartTranslations';

interface ServerStepProps {
  /** The ID of the server that was chosen. */
  onChosen: (serverId: string) => void;
  onBack: () => void;
}

/** Asks which MQTT server a device that is started empty is connected to. */
export function ServerStep({ onChosen, onBack }: Readonly<ServerStepProps>) {
  const { t } = useStartTranslations();
  const [serverId, setServerId] = useState<string | undefined>();
  return (
    <div className="flex max-w-xl flex-col gap-4" data-cy="device-server-step">
      <ServerSelect label={t('server.label')} value={serverId} onChange={setServerId} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onPress={onBack}>
          {t('template.back')}
        </Button>
        <Button
          variant="primary"
          isDisabled={serverId === undefined}
          onPress={() => serverId !== undefined && onChosen(serverId)}
          data-cy="device-server-continue"
        >
          {t('template.continue')}
        </Button>
      </div>
    </div>
  );
}
