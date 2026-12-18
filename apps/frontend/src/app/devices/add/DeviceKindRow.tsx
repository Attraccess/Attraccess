import { Link } from 'react-router-dom';
import { addDevicePath } from '../shared/devicePaths';
import type { DeviceKindEntry } from './useDeviceKinds';

/** One entry of the picker: it opens the add page of the kind. */
export function DeviceKindRow({ entry, onOpen }: Readonly<{ entry: DeviceKindEntry; onOpen: () => void }>) {
  const { kind } = entry;
  return (
    <li>
      <Link
        to={addDevicePath(kind.provider)}
        onClick={onOpen}
        className="flex items-start gap-3 rounded-lg p-3 hover:bg-default focus-visible:outline-2 focus-visible:outline-focus"
        data-cy={`device-add-kind-${kind.provider}`}
      >
        <span className="mt-0.5 shrink-0 text-accent">{kind.icon}</span>
        <span className="min-w-0">
          <span className="block font-medium wrap-anywhere">{kind.name}</span>
          <span className="block text-sm text-muted wrap-anywhere">{kind.description}</span>
        </span>
      </Link>
    </li>
  );
}
