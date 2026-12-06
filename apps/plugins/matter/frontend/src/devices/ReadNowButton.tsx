import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { useMatterTranslations } from '../i18n';
import { useMatterErrorText } from '../useMatterErrorText';
import { readEndpoint } from './commandApi';

/** "Read now": reads the values of this part from the device itself. Nothing on the device changes. */
export function ReadNowButton({
  nodeId,
  endpointId,
  onRead,
}: Readonly<{ nodeId: string; endpointId: number; onRead: () => Promise<unknown> }>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const [reading, setReading] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const read = async () => {
    setReading(true);
    setFailure(null);
    try {
      await readEndpoint(nodeId, endpointId);
      await onRead();
    } catch (error) {
      setFailure(error);
    } finally {
      setReading(false);
    }
  };
  return (
    <div className="mt:flex mt:flex-col mt:gap-2">
      <div>
        <Button size="sm" variant="tertiary" isPending={reading} onPress={() => void read()} data-cy="matter-read-now">
          <RefreshCwIcon className="mt:h-4 mt:w-4" />
          {t('devices.commands.read')}
        </Button>
      </div>
      {failure !== null && (
        <div data-cy="matter-read-error">
          <StatusAlert status="danger" title={errorText(failure, (code) => `devices.commands.readFailure.${code}`)} />
        </div>
      )}
    </div>
  );
}
