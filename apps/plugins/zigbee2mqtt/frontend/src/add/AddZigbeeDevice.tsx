// The one way to add a Zigbee device: connect to Zigbee2MQTT if that has not happened, then pair.
import { ErrorAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { useBridges } from '../shared/useBridges';
import { ConnectStep } from './ConnectStep';
import { PairStep } from './PairStep';

interface Props {
  onAdded(deviceId: string): void;
  onCancel(): void;
}

export function AddZigbeeDevice({ onAdded, onCancel }: Props) {
  const { bridges, error, reload } = useBridges();
  if (!bridges) return error ? <ErrorAlert error={error} /> : <TableDataLoadingIndicator />;
  return (
    <div className="zz:flex zz:flex-col zz:gap-4">
      {/* Asking again failed: what is on the page, such as a typed name, stays. */}
      <ErrorAlert error={error} />
      {bridges.length === 0 ? (
        <ConnectStep hasConnections={false} onConnected={() => void reload()} onCancel={onCancel} />
      ) : (
        <PairStep bridges={bridges} onAdded={onAdded} onCancel={onCancel} />
      )}
    </div>
  );
}
