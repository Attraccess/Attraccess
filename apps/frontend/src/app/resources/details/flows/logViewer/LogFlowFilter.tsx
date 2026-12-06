import { Checkbox, CheckboxGroup, Label } from '@heroui/react';
import { Select } from '../../../../../components/select';
import type { TFunction } from '@attraccess/plugins-frontend-ui';
import type { LogFlowFilter as FlowFilterChoice } from './useLogFlowFilter';

interface Props {
  t: TFunction;
  filter: FlowFilterChoice;
  onChange: (filter: FlowFilterChoice) => void;
  flows: Array<{ id: number; name: string }>;
  openFlowId: number;
}

/** "This flow" / "All flows" / "Choose…" with a multi-select of the owner's flows. */
export function LogFlowFilter({ t, filter, onChange, flows, openFlowId }: Readonly<Props>) {
  return (
    <div className="flex flex-col gap-2">
      <Select
        label={t('filter.label')}
        value={filter.mode}
        data-cy="flow-log-filter"
        onChange={(mode) => {
          if (mode === 'choose') onChange({ mode, flowIds: filter.mode === 'choose' ? filter.flowIds : [openFlowId] });
          else onChange({ mode: mode as 'this' | 'all' });
        }}
        items={[
          { key: 'this', label: t('filter.this') },
          { key: 'all', label: t('filter.all') },
          { key: 'choose', label: t('filter.choose') },
        ]}
      />
      {filter.mode === 'choose' && (
        <CheckboxGroup
          value={filter.flowIds.map(String)}
          onChange={(values) => onChange({ mode: 'choose', flowIds: values.map(Number) })}
        >
          <Label>{t('filter.chooseLabel')}</Label>
          {flows.map((flow) => (
            <Checkbox key={flow.id} value={String(flow.id)}>
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="min-w-0 wrap-anywhere">{flow.name}</span>
              </Checkbox.Content>
            </Checkbox>
          ))}
        </CheckboxGroup>
      )}
    </div>
  );
}
