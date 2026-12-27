import { ConfirmableButton, SelectableCardList } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useShellyTranslations } from '../i18n';
import type { JoinedDevice } from './api';

interface Props {
  devices: JoinedDevice[];
  /** What the person said is the Shelly. */
  confirmedId: string | null;
  onConfirm(deviceId: string): void;
}

/** Which of the devices that joined is the Shelly, when that cannot be told for certain. */
export function ChooseShelly({ devices, confirmedId, onConfirm }: Props) {
  const { t } = useShellyTranslations();
  const [selectedId, setSelectedId] = useState<string | null>(confirmedId);
  const selected = devices.find(({ deviceId }) => deviceId === selectedId);
  return (
    <>
      <p>{t('zigbee.candidates')}</p>
      <SelectableCardList
        aria-label={t('zigbee.candidates')}
        items={devices}
        getItemId={(device) => device.deviceId}
        getItemTextValue={(device) => device.name}
        renderItem={(device) => (
          <span className="sh:wrap-anywhere">
            {[device.manufacturer, device.model, device.deviceId].filter(Boolean).join(' · ')}
          </span>
        )}
        selectionMode="single"
        selectedId={selectedId}
        onSelectionChange={setSelectedId}
        className="sh:w-full"
      />
      {selected && selected.deviceId === confirmedId ? (
        <p role="status">{t('zigbee.beingRead')}</p>
      ) : (
        <ConfirmableButton
          label={t('zigbee.thisOne')}
          status="warning"
          isDisabled={!selected}
          confirm={{ title: t('zigbee.thisOneTitle'), message: t('zigbee.thisOneText') }}
          onConfirm={() => selected && onConfirm(selected.deviceId)}
        />
      )}
    </>
  );
}
