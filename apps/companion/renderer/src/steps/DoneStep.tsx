import { Heading } from '@heroui/react';
import { t } from '../translate';

interface Props {
  deviceId: number | null;
}

export function DoneStep({ deviceId }: Props) {
  return (
    <>
      <div>
        <Heading className="text-success">{t('done.title')}</Heading>
        <p className="text-sm leading-5 text-muted">{t('done.description')}</p>
      </div>
      {deviceId !== null && <p className="text-success text-sm text-center">{t('done.deviceId', { id: deviceId })}</p>}
    </>
  );
}
