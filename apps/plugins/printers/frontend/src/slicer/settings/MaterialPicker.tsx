// The offered materials of a printer: searchable, the chosen ones first.
import { useState } from 'react';
import { SearchField } from '@heroui/react';
import { SelectableCardList } from '@attraccess/plugins-frontend-ui';
import { MAX_MATERIALS } from '../../../../shared/slicer/limits';
import { usePrinterTranslations } from '../../i18n';

export function MaterialPicker({
  choices,
  selected,
  onChange,
}: {
  choices: { id: string; label: string }[];
  selected: Set<string>;
  onChange: (selected: Set<string>) => void;
}) {
  const { t } = usePrinterTranslations();
  const [search, setSearch] = useState('');
  /** The selection the order follows, kept from the first click on: cards must not move under the pointer. */
  const [ordered, setOrdered] = useState<Set<string> | null>(null);
  const first = ordered ?? selected;
  const wanted = search.trim().toLowerCase();
  const shown = choices
    .filter((choice) => choice.label.toLowerCase().includes(wanted))
    .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)));

  return (
    <div className="pr:flex pr:flex-col pr:gap-2">
      <h4 className="pr:text-sm pr:font-semibold">{t('slicer.setup.materials')}</h4>
      <SearchField
        value={search}
        onChange={(value) => {
          setSearch(value);
          setOrdered(null);
        }}
        // Enter must not submit the form around it.
        onSubmit={() => undefined}
        aria-label={t('slicer.setup.searchMaterials')}
        fullWidth
      >
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={t('slicer.setup.searchMaterials')} data-cy="printers-material-search" />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      {shown.length === 0 ? (
        <p className="pr:text-sm pr:text-muted">{t('slicer.setup.noMatch')}</p>
      ) : (
        <SelectableCardList
          aria-label={t('slicer.setup.materials')}
          selectionMode="multiple"
          items={shown}
          getItemId={(choice) => choice.id}
          getItemTextValue={(choice) => choice.label}
          renderItem={(choice) => <span className="pr:break-words pr:text-sm">{choice.label}</span>}
          selectedIds={selected}
          // Escape would drop the whole choice.
          escapeKeyBehavior="none"
          onSelectionChange={(next) => {
            setOrdered((current) => current ?? selected);
            // What the search hides stays chosen.
            const hidden = [...selected].filter((id) => !shown.some((choice) => choice.id === id));
            onChange(new Set([...next, ...hidden]));
          }}
          maxHeight="20rem"
        />
      )}
      {selected.size >= MAX_MATERIALS && (
        <p className="pr:text-sm pr:text-muted">{t('slicer.setup.materialsFull', { max: MAX_MATERIALS })}</p>
      )}
    </div>
  );
}
