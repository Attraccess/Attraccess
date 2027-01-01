// The settings for people who know what they do: by group in tabs, or found by name across all of them.
import { useEffect, useRef, useState } from 'react';
import { EmptyState, SearchField, Tabs } from '@heroui/react';
import { Button, TabsListContainer } from '@attraccess/plugins-frontend-ui';
import { limitsOf, OPTION_GROUPS, SLICE_OPTIONS, type OptionGroup } from '../../../shared/slicer/options';
import type { SliceChoices } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { matches } from '../shared/matches';
import { OptionInput } from './OptionInput';
import type { PlateSettings } from './plateSettings';

export function AllSettings({
  settings: { limits, defaults },
  advanced,
  onChange,
  onReset,
}: {
  settings: Pick<PlateSettings, 'limits' | 'defaults'>;
  advanced: SliceChoices['advanced'];
  /** Undefined takes the change back. */
  onChange: (key: string, value: string | number | undefined) => void;
  /** Takes all changes back. */
  onReset: () => void;
}) {
  const { t } = usePrinterTranslations();
  const [group, setGroup] = useState<OptionGroup>('shape');
  const [search, setSearch] = useState('');
  const count = Object.keys(advanced).length;
  const isSearching = search.trim() !== '';
  const box = useRef<HTMLElement>(null);
  const wasSearching = useRef(false);
  // The tabs are drawn anew after a search, scrolled to their start.
  useEffect(() => {
    const isBack = wasSearching.current && !isSearching;
    wasSearching.current = isSearching;
    if (!isBack) return undefined;
    // The list of tabs fills itself only after this.
    const frame = requestAnimationFrame(() =>
      box.current
        ?.querySelector('[role=tab][aria-selected=true]')
        ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [isSearching]);
  const nameOf = (item: OptionGroup) => t(`slicer.group.${item}`);

  const fields = (shown: OptionGroup, text = '') =>
    SLICE_OPTIONS.filter(
      (option) => option.group === shown && matches(`${t(`slicer.option.${option.key}`)} ${nameOf(shown)}`, text),
    ).map((option) => (
      <OptionInput
        key={option.key}
        option={limitsOf(option, limits)}
        profileValue={defaults[option.key]}
        value={advanced[option.key]}
        onChange={(value) => onChange(option.key, value)}
      />
    ));

  const results = () => {
    const found = OPTION_GROUPS.map((item) => ({ item, list: fields(item, search) })).filter(({ list }) => list.length);
    if (found.length === 0) return <EmptyState>{t('slicer.more.notFound')}</EmptyState>;
    return found.map(({ item, list }) => (
      <div key={item} role="group" aria-label={nameOf(item)} className="pr:flex pr:flex-col pr:gap-3">
        <span className="pr:text-xs pr:font-medium pr:text-muted">{nameOf(item)}</span>
        {list}
      </div>
    ));
  };

  return (
    <section
      ref={box}
      className="pr:flex pr:flex-col pr:gap-3"
      aria-label={t('slicer.more.title')}
      data-cy="printers-all-settings"
    >
      <div className="pr:flex pr:items-center pr:justify-between pr:gap-2">
        <h2 className="pr:text-sm pr:font-medium">
          {count ? t('slicer.more.titleChanged', { number: count }) : t('slicer.more.title')}
        </h2>
        {count > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onPress={() => {
              onReset();
              // The button goes away with the changes.
              box.current?.querySelector('input')?.focus({ preventScroll: true });
            }}
          >
            {t('slicer.more.resetAll')}
          </Button>
        )}
      </div>
      <SearchField value={search} onChange={setSearch} aria-label={t('slicer.more.find')} fullWidth>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={t('slicer.more.find')} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      {isSearching ? (
        results()
      ) : (
        <Tabs selectedKey={group} onSelectionChange={(key) => setGroup(key as OptionGroup)} variant="secondary">
          <TabsListContainer>
            <Tabs.List aria-label={t('slicer.more.title')}>
              {OPTION_GROUPS.map((item) => (
                <Tabs.Tab key={item} id={item}>
                  {nameOf(item)}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </TabsListContainer>
          {OPTION_GROUPS.map((item) => (
            <Tabs.Panel key={item} id={item} className="pr:flex pr:flex-col pr:gap-3 pr:px-0">
              {fields(item)}
            </Tabs.Panel>
          ))}
        </Tabs>
      )}
    </section>
  );
}
