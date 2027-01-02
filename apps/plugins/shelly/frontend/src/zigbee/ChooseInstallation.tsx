import { SelectableCardList } from '@attraccess/plugins-frontend-ui';
import { useId } from 'react';
import { useShellyTranslations } from '../i18n';
import type { Bridge } from './api';

interface Props {
  bridges: Bridge[];
  selectedId: number;
  onSelect(id: number): void;
}

const title = ({ name, baseTopic }: Bridge) => name ?? baseTopic;
/** The MQTT server tells equal base topics apart. */
const where = ({ name, baseTopic, mqttServerName }: Bridge) =>
  [mqttServerName, name && baseTopic].filter(Boolean).join(' · ');

/** Which of several Zigbee2MQTT installations the Shelly joins. */
export function ChooseInstallation({ bridges, selectedId, onSelect }: Props) {
  const { t } = useShellyTranslations();
  const headingId = useId();
  return (
    <div className="sh:flex sh:w-full sh:flex-col sh:gap-2">
      <h4 id={headingId} className="sh:font-medium">
        {t('zigbee.which')}
      </h4>
      <SelectableCardList
        aria-labelledby={headingId}
        items={bridges}
        getItemId={(item) => String(item.id)}
        getItemTextValue={(item) => `${title(item)} ${where(item)}`}
        renderItem={(item) => (
          <>
            <span className="sh:font-medium sh:wrap-anywhere">{title(item)}</span>
            <span className="sh:text-sm sh:text-muted sh:wrap-anywhere">{where(item)}</span>
          </>
        )}
        selectionMode="single"
        selectedId={String(selectedId)}
        onSelectionChange={(id) => id !== null && onSelect(Number(id))}
      />
    </div>
  );
}
