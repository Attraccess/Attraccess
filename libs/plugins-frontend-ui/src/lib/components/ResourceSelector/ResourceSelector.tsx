// Resource selector table with search and selection state
// FEATURE: Resource selection for plugins using HeroUI v3 Table compound
import { useTranslations } from '../../i18n';
import { useGetAllResources } from '@attraccess/react-query-client';
import {
  Checkbox,
  TextField,
  Label,
  InputGroup,
  Spinner,
  TableRoot,
  TableScrollContainer,
  TableContent,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from '@heroui/react';
import { SearchIcon } from 'lucide-react';
import { useState, PropsWithChildren } from 'react';
import de from './ResourceSelector.de.json';
import en from './ResourceSelector.en.json';
import { Button } from '../button';

interface Props {
  selection: number[];
  onSelectionChange: (selection: number[]) => void;
  multiple?: boolean;
  listClassName?: string;
}

const MAX_VISIBLE_ROWS = 7;
const LIST_ROW_HEIGHT_PX = 49;
const LIST_HEADER_HEIGHT_PX = 44;

export const ListboxWrapper = ({ children }: PropsWithChildren) => (
  <div className="border border-border px-1 py-2 rounded-lg">{children}</div>
);

export function ResourceSelector(props: Readonly<Props>) {
  const { selection, onSelectionChange, multiple = true, listClassName = '' } = props;
  const [search, setSearch] = useState('');

  const { t } = useTranslations({ de, en });

  const { data: resourceSearchResults, isLoading: isResourceSearchLoading } = useGetAllResources({
    query: { limit: 15, page: 1, search },
  });

  return (
    <div className="flex flex-col gap-2">
      <TextField value={search} onChange={setSearch} className="w-full">
        <Label>{t('search.label')}</Label>
        <InputGroup>
          <InputGroup.Prefix>
            <SearchIcon className="size-4 text-muted" />
          </InputGroup.Prefix>
          <InputGroup.Input placeholder={t('search.placeholder')} />
          {isResourceSearchLoading ? (
            <InputGroup.Suffix>
              <Spinner size="sm" />
            </InputGroup.Suffix>
          ) : null}
        </InputGroup>
      </TextField>
      <TableRoot
        className={listClassName}
        style={{ maxHeight: LIST_HEADER_HEIGHT_PX + MAX_VISIBLE_ROWS * LIST_ROW_HEIGHT_PX, overflowY: 'auto' }}
      >
        <TableScrollContainer>
          <TableContent
            // The grid itself needs the name; on the wrapper screen readers never hear it.
            aria-label={t('table.ariaLabel')}
            selectionMode={multiple ? 'multiple' : 'single'}
            selectedKeys={new Set(selection.map(String))}
            onSelectionChange={(keys) => {
              const visibleIds = (resourceSearchResults?.data ?? []).map((r) => r.id);
              if (!multiple) {
                onSelectionChange(keys === 'all' ? visibleIds : Array.from(keys).map((k) => Number(k)));
                return;
              }
              // The header checkbox only acts on the rows the search shows: selections hidden by the
              // current search are kept, both when selecting and when clearing all visible rows.
              const visible = new Set(visibleIds);
              const hidden = selection.filter((id) => !visible.has(id));
              const chosen = keys === 'all' ? visibleIds : Array.from(keys).map((k) => Number(k));
              onSelectionChange([...new Set([...hidden, ...chosen])]);
            }}
          >
            <TableHeader>
              <TableColumn className="pr-0 w-0">
                {multiple ? (
                  <Checkbox aria-label={t('table.ariaLabel')} slot="selection">
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                    </Checkbox.Content>
                  </Checkbox>
                ) : null}
              </TableColumn>
              <TableColumn className="w-full" isRowHeader>
                {t('table.columns.name.header')}
              </TableColumn>
            </TableHeader>
            <TableBody items={resourceSearchResults?.data ?? []}>
              {(resource) => (
                <TableRow key={resource.id} id={String(resource.id)}>
                  <TableCell className="pr-0">
                    <Checkbox aria-label={resource.name} slot="selection" variant="secondary">
                      <Checkbox.Content>
                        <Checkbox.Control>
                          <Checkbox.Indicator />
                        </Checkbox.Control>
                      </Checkbox.Content>
                    </Checkbox>
                  </TableCell>
                  <TableCell>{resource.name}</TableCell>
                </TableRow>
              )}
            </TableBody>
          </TableContent>
        </TableScrollContainer>
      </TableRoot>
      {/* A selected resource the caller may no longer see has no row here, so this is the only way to drop it. */}
      {multiple && selection.length > 0 ? (
        <Button variant="tertiary" size="sm" className="self-start" onPress={() => onSelectionChange([])}>
          {t('selection.clear')}
        </Button>
      ) : null}
    </div>
  );
}
