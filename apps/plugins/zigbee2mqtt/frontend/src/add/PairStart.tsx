// Before the network is open: what to do with the device, which installation, and the start.
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { Bridge } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { ErrorAlert } from '../shared/ErrorAlert';
import { ChooseInstallation } from './ChooseInstallation';

interface Props {
  bridges: Bridge[];
  bridge: Bridge;
  isStarting: boolean;
  error: Error | null;
  onSelect(id: number | null): void;
  onStart(): void;
  onCancel(): void;
}

export function PairStart({ bridges, bridge, isStarting, error, onSelect, onStart, onCancel }: Props) {
  const { t } = useZigbeeTranslations();
  return (
    <div className="zz:flex zz:flex-col zz:gap-4">
      <h2 className="zz:text-lg zz:font-semibold">{t('pair.title')}</h2>
      <p className="zz:text-sm zz:text-muted">{t('pair.hint')}</p>
      {bridges.length > 1 && <ChooseInstallation bridges={bridges} selectedId={bridge.id} onSelect={onSelect} />}
      {bridge.status !== 'online' && (
        <StatusAlert status="warning">{t('pair.notReady', { status: t(`status.${bridge.status}`) })}</StatusAlert>
      )}
      <ErrorAlert error={error} />
      <div className="zz:flex zz:flex-wrap zz:gap-2">
        <Button
          isDisabled={bridge.status !== 'online'}
          isPending={isStarting}
          onPress={onStart}
          data-cy="zigbee-start-pairing"
        >
          {t('pair.start')}
        </Button>
        <Button variant="secondary" onPress={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
