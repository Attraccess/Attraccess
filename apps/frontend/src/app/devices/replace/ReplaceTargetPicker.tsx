import type { DeviceListItemDto } from '@attraccess/react-query-client';
import { SelectableCardList, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { SearchField } from '@heroui/react';
import { useState } from 'react';
import { DeviceHealthChip } from '../shared/DeviceHealthChip';
import { useReplaceTranslations } from './useReplaceTranslations';

/** From this many devices on the list is searched rather than read. */
const SEARCH_FROM = 11;

interface ReplaceTargetPickerProps {
  /** Undefined while they are loaded. */
  targets: DeviceListItemDto[] | undefined;
  selectedId: string | null;
  suggestedId: string | undefined;
  onSelect: (id: string | null) => void;
}

/** The Zigbee devices and groups the MQTT device can be replaced by, the suggested one first. */
export function ReplaceTargetPicker({
  targets,
  selectedId,
  suggestedId,
  onSelect,
}: Readonly<ReplaceTargetPickerProps>) {
  const { t, language } = useReplaceTranslations();
  const [search, setSearch] = useState('');
  if (!targets) return <TableDataLoadingIndicator />;
  if (targets.length === 0) return <p>{t('page.noTargets')}</p>;
  const wanted = search.trim().toLocaleLowerCase(language);
  const found = targets.some(({ id, name }) => id !== selectedId && name.toLocaleLowerCase(language).includes(wanted));
  const items = targets
    // The chosen one stays in sight: everything below is about it.
    .filter(({ id, name }) => id === selectedId || name.toLocaleLowerCase(language).includes(wanted))
    .sort(
      (a, b) => Number(b.id === suggestedId) - Number(a.id === suggestedId) || a.name.localeCompare(b.name, language),
    );
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">{t('page.with')}</h2>
      {targets.length >= SEARCH_FROM && (
        <SearchField value={search} onChange={setSearch} aria-label={t('page.search')} className="max-w-sm">
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t('page.search')} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      )}
      {wanted && !found && <p className="text-sm text-muted">{t('page.noMatch')}</p>}
      <SelectableCardList
        aria-label={t('page.with')}
        selectionMode="single"
        selectedId={selectedId}
        onSelectionChange={onSelect}
        items={items}
        getItemId={({ id }) => id}
        getItemTextValue={({ name }) => name}
        maxHeight={320}
        renderItem={(device) => (
          <>
            <span className="font-medium wrap-anywhere">{device.name}</span>
            <span className="text-sm text-muted">
              {device.id === suggestedId ? t('page.suggested') : device.providerName}
            </span>
            {device.health.state !== 'reachable' && <DeviceHealthChip health={device.health} missing={null} />}
          </>
        )}
      />
    </section>
  );
}
