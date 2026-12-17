import { NewDeviceFlow } from '../start/NewDeviceFlow';

interface AddHttpDeviceProps {
  /** The device was saved; its ID. */
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
}

/** The add page of HTTP devices: the template to start from, or an empty form. There is nothing to search for. */
export function AddHttpDevice({ onAdded, onCancel }: Readonly<AddHttpDeviceProps>) {
  return <NewDeviceFlow kind="http" onAdded={onAdded} onCancel={onCancel} />;
}
