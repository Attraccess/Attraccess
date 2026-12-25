// The one way to add a Zigbee device: connect to Zigbee2MQTT if that has not happened, then pair.
import { TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { ErrorAlert } from '../shared/ErrorAlert';
import { useBridges } from '../shared/useBridges';
import { ConnectStep } from './ConnectStep';
import { PairStep } from './PairStep';

interface Props {
  onAdded(deviceId: string): void;
  onCancel(): void;
}

export function AddZigbeeDevice({ onAdded, onCancel }: Props) {
  const { bridges, error, reload } = useBridges();
  if (error) return <ErrorAlert error={new Error(error)} />;
  if (!bridges) return <TableDataLoadingIndicator />;
  if (bridges.length === 0) return <ConnectStep onConnected={() => void reload()} onCancel={onCancel} />;
  return <PairStep bridges={bridges} onAdded={onAdded} onCancel={onCancel} />;
}
