import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { useMatterTranslations } from '../i18n';
import { useMatterErrorText } from '../useMatterErrorText';
import { readEndpoint } from './commandApi';

/** "Read now": reads the values of this part from the device itself. Nothing on the device changes. */
export function ReadNowButton({
  endpointRef,
  onRead,
}: Readonly<{ endpointRef: string; onRead: () => Promise<unknown> }>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const [reading, setReading] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const read = async () => {
    setReading(true);
    setFailure(null);
    try {
      await readEndpoint(endpointRef);
      await onRead();
    } catch (error) {
      setFailure(error);
    } finally {
      setReading(false);
    }
  };
  return (
    <div className="mt:flex mt:flex-col mt:items-start mt:gap-2">
      <Button size="sm" variant="tertiary" isPending={reading} onPress={() => void read()} data-cy="matter-read-now">
        <RefreshCwIcon className="mt:h-4 mt:w-4" />
        {t('devices.commands.read')}
      </Button>
      {failure !== null && (
        <div data-cy="matter-read-error">
          <StatusAlert status="danger" title={errorText(failure, (code) => `devices.commands.readFailure.${code}`)} />
        </div>
      )}
    </div>
  );
}
