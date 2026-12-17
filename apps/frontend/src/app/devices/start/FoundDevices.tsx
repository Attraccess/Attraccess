import type { DiscoveredDeviceDto } from '@attraccess/react-query-client';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useToastMessage } from '../../../components/toastProvider';
import { FoundDeviceCard } from './FoundDeviceCard';
import { useAddFoundDevices, type AddedDevice } from './useAddFoundDevices';
import { useStartTranslations } from './useStartTranslations';

/** What the search found. The administrator picks; nothing is added by itself. */
interface FoundDevicesProps {
  devices: readonly DiscoveredDeviceDto[];
  /** Exactly one device was added by one request. */
  onAdded: (deviceId: string) => void;
  /** The person is done: back to the devices. */
  onDone: () => void;
}

export function FoundDevices({ devices, onAdded, onDone }: Readonly<FoundDevicesProps>) {
  const { t } = useStartTranslations();
  const toast = useToastMessage();
  const { add, isAdding, failed } = useAddFoundDevices();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [added, setAdded] = useState<readonly AddedDevice[]>([]);

  if (devices.length === 0) {
    return (
      <StatusAlert status="default" title={t('find.nothing')}>
        {t('find.nothingText')}
      </StatusAlert>
    );
  }

  const select = (discoveryId: string, isSelected: boolean) =>
    setSelected((before) => {
      const next = new Set(before);
      if (isSelected) next.add(discoveryId);
      else next.delete(discoveryId);
      return next;
    });
  const addSelected = async () => {
    const done = await add(devices.filter(({ discoveryId }) => selected.has(discoveryId)));
    setAdded((before) => [...before, ...done]);
    setSelected((before) => new Set([...before].filter((id) => !done.some(({ discoveryId }) => discoveryId === id))));
    if (done.length > 0) toast.success({ title: t('find.added', { count: done.length }) });
    // One new device is what the person came for: show it. Several stay on the list, with links to each.
    if (done.length === 1 && selected.size === 1) onAdded(done[0].id);
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="font-medium" aria-live="polite">
        {t('find.found', { count: devices.length })}
      </p>
      {devices.map((device) => (
        <FoundDeviceCard
          key={device.discoveryId}
          device={{
            ...device,
            alreadyAdded: [
              ...device.alreadyAdded,
              ...added.filter(({ discoveryId }) => discoveryId === device.discoveryId),
            ],
          }}
          isSelected={selected.has(device.discoveryId)}
          onSelect={(isSelected) => select(device.discoveryId, isSelected)}
        />
      ))}
      {failed.length > 0 && (
        <StatusAlert status="danger" title={t('find.addFailed')} data-cy="device-find-failed">
          <ul className="list-disc pl-5 wrap-anywhere">
            {failed.map(({ name, reason }) => (
              <li key={name}>{t('find.addFailedItem', { name, reason })}</li>
            ))}
          </ul>
        </StatusAlert>
      )}
      {added.length > 0 && (
        <Button variant="secondary" className="self-end" onPress={onDone} data-cy="device-find-done">
          {t('find.done')}
        </Button>
      )}
      <Button
        variant="primary"
        className="self-end"
        isDisabled={selected.size === 0}
        isPending={isAdding}
        onPress={() => void addSelected()}
        data-cy="device-find-add"
      >
        {selected.size === 0 ? t('find.addNone') : t('find.add', { count: selected.size })}
      </Button>
    </div>
  );
}
