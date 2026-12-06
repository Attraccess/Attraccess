import { SettingsIcon } from 'lucide-react';
import { LabeledSwitch, PageHeader } from '@attraccess/plugins-frontend-ui';
import type { NamedFlow } from './types';
import { useNamedFlowTranslations } from './useNamedFlowTranslations';

interface Props {
  flow: NamedFlow;
  backTo: string;
  isSaving: boolean;
  onEnabledChange: (enabled: boolean) => void;
  onEditDetails: () => void;
  /** Prefix of the `data-cy` attributes, e.g. `global-flow`. */
  dataCy: string;
}

/** The header of a flow editor: the flow's name, its on/off switch and the way to edit its details. */
export function FlowEditorHeader(props: Readonly<Props>) {
  const { flow, backTo, isSaving, onEnabledChange, onEditDetails, dataCy } = props;
  const { t } = useNamedFlowTranslations();

  return (
    <PageHeader
      title={flow.name}
      // A long description must not squeeze the canvas; all of it is in "Edit details".
      subtitle={
        flow.description ? (
          <p className="line-clamp-2 wrap-anywhere" title={flow.description}>
            {flow.description}
          </p>
        ) : undefined
      }
      backTo={backTo}
      noMargin
      actions={[
        {
          key: 'enabled',
          label: t('enabled'),
          renderTrigger: () => (
            <LabeledSwitch
              isSelected={flow.enabled}
              isDisabled={isSaving}
              onChange={onEnabledChange}
              data-cy={`${dataCy}-enabled-switch`}
            >
              {t('enabled')}
            </LabeledSwitch>
          ),
        },
        {
          key: 'edit-details',
          label: t('editDetails'),
          icon: <SettingsIcon size={16} />,
          onPress: onEditDetails,
          dataCy: `${dataCy}-edit-details`,
        },
      ]}
    />
  );
}
