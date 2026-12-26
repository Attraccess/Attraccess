import type { DeviceListItemDto } from '@attraccess/react-query-client';
import { SelectableCardList } from '@attraccess/plugins-frontend-ui';
import { useReplaceTranslations } from './useReplaceTranslations';

interface ReplaceTargetPickerProps {
  targets: DeviceListItemDto[];
  selectedId: string | null;
  suggestedId: string | undefined;
  onSelect: (id: string | null) => void;
}

/** The Zigbee devices and groups the MQTT device can be replaced by. */
export function ReplaceTargetPicker({
  targets,
  selectedId,
  suggestedId,
  onSelect,
}: Readonly<ReplaceTargetPickerProps>) {
  const { t } = useReplaceTranslations();
  if (targets.length === 0) return <p>{t('page.noTargets')}</p>;
  return (
    <SelectableCardList
      aria-label={t('page.with')}
      selectionMode="single"
      selectedId={selectedId}
      onSelectionChange={onSelect}
      items={targets}
      getItemId={({ id }) => id}
      getItemTextValue={({ name }) => name}
      maxHeight={320}
      renderItem={(device) => (
        <>
          <span className="font-medium wrap-anywhere">{device.name}</span>
          <span className="text-sm text-muted">
            {device.id === suggestedId ? t('page.suggested') : device.providerName}
          </span>
        </>
      )}
    />
  );
}
