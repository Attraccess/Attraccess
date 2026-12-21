import { Autocomplete, Description, EmptyState, Header, Label, ListBox, SearchField, useFilter } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { FlowVariableDto, ResourceFlowVariableScope } from '@attraccess/react-query-client';
import { useContext, useMemo } from 'react';
import { FlowContext, type FlowContextType } from '../context/flowContext';
import nodesDe from '../node/de.json';
import nodesEn from '../node/en.json';
import { useFlowOwnerVariableList } from '../variablesModal/useFlowOwnerVariableList';
import { buildInsertValueSections, type InsertableVariable, type VariableScope } from './buildInsertValueSections';
import { useNodeInputData } from './NodeInputDataContext';
import { stepTitlesByResultKey } from './stepTitlesByResultKey';
import de from './de.json';
import en from './en.json';

interface Props {
  /** Called with the path of the chosen value. */
  onChoose: (path: string) => void;
}

const KEY_NAME = /^\w+$/;
const SCOPES: Readonly<Record<`${ResourceFlowVariableScope}`, VariableScope>> = {
  flow: 'flow',
  resource: 'resource',
  global: 'global',
};
const NO_STEPS: FlowContextType['nodes'] = [];

const insertableVariable = ({ scope, key, value }: FlowVariableDto): InsertableVariable => ({
  scope: SCOPES[scope],
  key,
  value,
});

/** The values the picker offers, searchable: input data, resource fields and variables. Mounted while it is open. */
export function InsertValueMenu({ onChoose }: Readonly<Props>) {
  const { t, tExists } = useTranslations({ en, de });
  const { contains } = useFilter({ sensitivity: 'base' });
  const { input, truncated } = useNodeInputData();
  const { t: tNode, tExists: tNodeExists } = useTranslations({ en: nodesEn, de: nodesDe });
  const flow = useContext(FlowContext);
  const owner = flow?.owner;
  const steps = flow?.nodes ?? NO_STEPS;
  const schemas = flow?.nodeSchemasByType;
  const { variables } = useFlowOwnerVariableList(owner, owner !== undefined);

  const stepTitles = useMemo(
    () =>
      stepTitlesByResultKey(steps, (type) => {
        const key = `nodes.${type}.title`;
        return tNodeExists(key) ? tNode(key) : (schemas?.get(type)?.label ?? type);
      }),
    [steps, schemas, tNode, tNodeExists],
  );

  const sections = useMemo(
    () =>
      buildInsertValueSections({
        input,
        variables: (variables ?? []).map(insertableVariable),
        hasResource: owner?.kind !== 'global' || (typeof input === 'object' && input !== null && 'resource' in input),
        stepTitles,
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
          stepSectionTitle: (step, key) => t('insertValue.sections.fromStep', { step, key }),
        },
      }),
    [input, variables, owner, stepTitles, t, tExists],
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
