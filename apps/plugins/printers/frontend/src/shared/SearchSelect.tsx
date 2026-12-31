// Choosing one of many: a field that opens a list with a search on top. For lists that can grow past about ten.
import { useMemo, useState } from 'react';
import { Autocomplete, Description, EmptyState, Label, ListBox, SearchField } from '@heroui/react';
import { usePrinterTranslations } from '../i18n';
import { matches } from './matches';

export interface SearchOption {
  value: string;
  label: string;
  /** Said beside the name, and found by the search too. */
  hint?: string;
}

/** More rows than this only cost time: nobody reads them, everybody types. */
const MAX_SHOWN = 100;

export function SearchSelect({
  label,
  value,
  options,
  onChange,
  description,
  placeholder,
  isDisabled,
  dataCy,
}: {
  label: string;
  value: string | null;
  options: readonly SearchOption[];
  onChange: (value: string) => void;
  description?: string;
  /** Shown while nothing is chosen, or for a chosen one that is not in the list. */
  placeholder?: string;
  isDisabled?: boolean;
  dataCy?: string;
}) {
  const { t } = usePrinterTranslations();
  const [search, setSearch] = useState('');
  const found = useMemo(
    () => options.filter((option) => matches(`${option.label} ${option.hint ?? ''}`, search)),
    [options, search],
  );
  // The chosen one first while nothing is searched for, however long the list is.
  const chosen = options.find((option) => option.value === value);
  const listed =
    chosen && !search && found.indexOf(chosen) >= MAX_SHOWN
      ? [chosen, ...found.filter((item) => item !== chosen)]
      : found;
  const shown = listed.slice(0, MAX_SHOWN);

  return (
    <Autocomplete
      value={value}
      onChange={(next) => next !== null && onChange(String(next))}
      onOpenChange={(open) => !open && setSearch('')}
      placeholder={placeholder}
      isDisabled={isDisabled}
      allowsEmptyCollection
      fullWidth
      data-cy={dataCy}
    >
      <Label>{label}</Label>
      <Autocomplete.Trigger>
        <Autocomplete.Value className="pr:min-w-0 pr:flex-1">
          {() => <span className="pr:block pr:truncate">{chosen?.label ?? placeholder}</span>}
        </Autocomplete.Value>
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>
      {description && <Description>{description}</Description>}
      <Autocomplete.Popover>
        <Autocomplete.Filter inputValue={search} onInputChange={setSearch} filter={() => true}>
          <SearchField autoFocus aria-label={t('common.search')} variant="secondary">
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={t('common.search')} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          <ListBox
            aria-label={t('common.choices')}
            renderEmptyState={() => <EmptyState>{t('common.noMatch')}</EmptyState>}
          >
            {shown.map((option) => (
              <ListBox.Item key={option.value} id={option.value} textValue={option.label}>
                <span className="pr:flex pr:min-w-0 pr:flex-col">
                  <span className="pr:wrap-anywhere">{option.label}</span>
                  {option.hint && <span className="pr:text-xs pr:text-muted">{option.hint}</span>}
                </span>
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
          {listed.length > shown.length && (
            <p className="pr:px-3 pr:py-2 pr:text-xs pr:text-muted">
              {t('common.moreMatches', { number: listed.length - shown.length })}
            </p>
          )}
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  );
}
