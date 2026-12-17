import { ModalBody, ModalHeader, ModalHeading, SearchField } from '@heroui/react';
import { StandardModal } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { AddOptionRow } from './AddOptionRow';
import { groupAddOptions, matchesAddOption, useAddOptions } from './useAddOptions';
import { useAddTranslations } from './useAddTranslations';

interface AddDevicePickerProps {
  isOpen: boolean;
  onClose: () => void;
}

/** "Add device": what can be added, grouped by the provider that offers it, with a search. */
export function AddDevicePicker({ isOpen, onClose }: Readonly<AddDevicePickerProps>) {
  const { t } = useAddTranslations();
  const [search, setSearch] = useState('');
  const options = useAddOptions();
  const groups = groupAddOptions(options.filter((entry) => matchesAddOption(entry, search)));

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
        <ModalBody className="flex flex-col gap-4 overflow-y-auto">
          {groups.map(({ provider, providerName, entries }) => (
            <section key={provider} aria-labelledby={`device-add-group-${provider}`}>
              <h3
                id={`device-add-group-${provider}`}
                className="mb-1 px-3 text-xs font-semibold uppercase tracking-wider text-muted"
              >
                {providerName}
              </h3>
              <ul>
                {entries.map((entry) => (
                  <AddOptionRow key={entry.option.key} entry={entry} onOpen={onClose} />
                ))}
              </ul>
            </section>
          ))}
          {groups.length === 0 && (
            <p className="px-3 text-sm text-muted" data-cy="device-add-nothing">
              {t(options.length === 0 ? 'picker.none' : 'picker.noMatch')}
            </p>
          )}
        </ModalBody>
      </>
    </StandardModal>
  );
}
