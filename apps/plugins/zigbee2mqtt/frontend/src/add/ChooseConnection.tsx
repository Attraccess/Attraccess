// Which of several connections to pair with; the MQTT server tells equal base topics apart.
import { SelectableCardList } from '@attraccess/plugins-frontend-ui';
import { useId } from 'react';
import type { Bridge } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { serverNameOf } from '../shared/serverNameOf';

interface Props {
  bridges: Bridge[];
  selectedId: number;
  onSelect(id: number | null): void;
}

const title = (bridge: Bridge) => bridge.name ?? bridge.baseTopic;
const where = (bridge: Bridge) =>
  bridge.name ? `${serverNameOf(bridge)} · ${bridge.baseTopic}` : serverNameOf(bridge);

export function ChooseConnection({ bridges, selectedId, onSelect }: Props) {
  const { t } = useZigbeeTranslations();
  const headingId = useId();
  return (
    <div className="zz:flex zz:flex-col zz:gap-2">
      <h3 id={headingId} className="zz:font-medium">
        {t('pair.which')}
      </h3>
      <SelectableCardList
        aria-labelledby={headingId}
        items={bridges}
        getItemId={(item) => String(item.id)}
        getItemTextValue={(item) => `${title(item)} ${where(item)}`}
        renderItem={(item) => (
          <>
            <span className="zz:font-medium zz:wrap-anywhere">{title(item)}</span>
            <span className="zz:text-sm zz:text-muted zz:wrap-anywhere">{where(item)}</span>
          </>
        )}
        selectionMode="single"
        selectedId={String(selectedId)}
        onSelectionChange={(id) => onSelect(id === null ? null : Number(id))}
      />
    </div>
  );
}
