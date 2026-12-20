import { Autocomplete, Description, EmptyState, Header, Label, ListBox, SearchField, useFilter } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useContext, useMemo } from 'react';
import { FlowContext } from '../context/flowContext';
import type { FlowOwner } from '../flowOwner';
import { useFlowOwnerVariables } from '../variablesModal/useFlowOwnerVariables';
import { buildInsertValueSections, type InsertableVariable } from './buildInsertValueSections';
import { useNodeInputData } from './NodeInputDataContext';
import de from './de.json';
import en from './en.json';

interface Props {
  /** Called with the path of the chosen value. */
  onChoose: (path: string) => void;
}

/** Stands in for a missing owner; its variables are never asked for. */
const NO_OWNER: FlowOwner = { kind: 'global', flowId: 0 };
const IGNORE = () => undefined;
const IGNORE_CALLBACKS = { onSaved: IGNORE, onDeleted: IGNORE, onError: IGNORE };
const KEY_NAME = /^\w+$/;

/** The values the picker offers, searchable: input data, resource fields and variables. Mounted while it is open. */
export function InsertValueMenu({ onChoose }: Readonly<Props>) {
  const { t, tExists } = useTranslations({ en, de });
  const { contains } = useFilter({ sensitivity: 'base' });
  const { input, truncated } = useNodeInputData();
  const owner = useContext(FlowContext)?.owner;
  const { variables } = useFlowOwnerVariables(owner ?? NO_OWNER, owner !== undefined, IGNORE_CALLBACKS);

  const sections = useMemo(
    () =>
      buildInsertValueSections({
        input,
        variables: (variables ?? []) as unknown as InsertableVariable[],
        hasResource: owner?.kind !== 'global' || (typeof input === 'object' && input !== null && 'resource' in input),
        texts: {
          inputTitle: t('insertValue.sections.input'),
          resourceTitle: t('insertValue.sections.resource'),
          variableTitles: {
            flow: t('insertValue.sections.variables.flow'),
            resource: t('insertValue.sections.variables.resource'),
            global: t('insertValue.sections.variables.global'),
          },
          keyLabel: (key) =>
            KEY_NAME.test(key) && tExists(`insertValue.keys.${key}`) ? t(`insertValue.keys.${key}`) : undefined,
        },
      }),
    [input, variables, owner, t, tExists],
  );
  const pathById = useMemo(
    () => new Map(sections.flatMap((section) => section.items.map((item) => [item.id, item.path] as const))),
    [sections],
  );

  return (
    <div className="flex flex-col gap-2">
      {input === undefined ? <Description>{t('insertValue.noInput')}</Description> : null}
      {truncated ? <Description>{t('insertValue.truncated')}</Description> : null}
      <Autocomplete.Filter filter={contains}>
        <SearchField autoFocus name="insert-value-search" variant="secondary" aria-label={t('insertValue.search')}>
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t('insertValue.search')} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        <ListBox
          aria-label={t('insertValue.button')}
          className="max-h-80 overflow-y-auto"
          onAction={(key) => {
            const path = pathById.get(String(key));
            if (path) onChoose(path);
          }}
          renderEmptyState={() => <EmptyState>{t('insertValue.empty')}</EmptyState>}
        >
          {sections.map((section) => (
            <ListBox.Section key={section.id} id={section.id}>
              <Header>{section.title}</Header>
              {section.items.map((item) => (
                <ListBox.Item
                  key={item.id}
                  id={item.id}
                  textValue={`${section.title} ${item.label} ${item.path} ${item.sample}`}
                >
                  <div className="flex min-w-0 flex-col">
                    <Label>{item.label}</Label>
                    {item.sample ? <Description className="truncate">{item.sample}</Description> : null}
                  </div>
                </ListBox.Item>
              ))}
            </ListBox.Section>
          ))}
        </ListBox>
      </Autocomplete.Filter>
    </div>
  );
}
