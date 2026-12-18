import { ModalBody, ModalHeader, ModalHeading, SearchField } from '@heroui/react';
import { StandardModal } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { DeviceKindRow } from './DeviceKindRow';
import { matchesDeviceKind, useDeviceKinds } from './useDeviceKinds';
import { useAddTranslations } from './useAddTranslations';

interface AddDevicePickerProps {
  isOpen: boolean;
  onClose: () => void;
}

/** "Add device": one entry per kind of device that can be added, with a search. */
export function AddDevicePicker({ isOpen, onClose }: Readonly<AddDevicePickerProps>) {
  const { t } = useAddTranslations();
  const [search, setSearch] = useState('');
  const kinds = useDeviceKinds();
  const entries = kinds.filter((entry) => matchesDeviceKind(entry, search));

  return (
    <StandardModal
      isOpen={isOpen}
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      dialogProps={{ className: 'max-h-[85dvh]' }}
      data-cy="device-add-picker"
    >
      <>
        <ModalHeader className="flex-col items-stretch gap-3">
          <ModalHeading>{t('picker.title')}</ModalHeading>
          <SearchField value={search} onChange={setSearch} autoFocus aria-label={t('picker.search')}>
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={t('picker.search')} data-cy="device-add-search" />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
        </ModalHeader>
        <ModalBody className="overflow-y-auto">
          <ul className="flex flex-col">
            {entries.map((entry) => (
              <DeviceKindRow key={entry.kind.provider} entry={entry} onOpen={onClose} />
            ))}
          </ul>
          {entries.length === 0 && (
            <p className="px-3 text-sm text-muted" data-cy="device-add-nothing">
              {t(kinds.length === 0 ? 'picker.none' : 'picker.noMatch')}
            </p>
          )}
        </ModalBody>
      </>
    </StandardModal>
  );
}
