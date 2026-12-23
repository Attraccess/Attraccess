import { Description, Label, Radio, RadioGroup } from '@heroui/react';
import { FailedSessionEndAction } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { EditorTabProps } from './props';
import en from '../resourceEditModal.en.json';
import de from '../resourceEditModal.de.json';

const ACTIONS = [
  FailedSessionEndAction.START_MAINTENANCE,
  FailedSessionEndAction.REQUEST_MAINTENANCE,
  FailedSessionEndAction.KEEP_RUNNING,
];

/** What the machine does once its device kept a session from ending for the second time. */
export function FailedSessionEndSetting({
  formData,
  setField,
}: Readonly<Pick<EditorTabProps, 'formData' | 'setField'>>) {
  const { t } = useTranslations({ en, de });

  return (
    <RadioGroup
      value={formData.failedSessionEndAction ?? FailedSessionEndAction.REQUEST_MAINTENANCE}
      onChange={(value) => setField('failedSessionEndAction', value as FailedSessionEndAction)}
      data-cy="resource-edit-modal-failed-session-end"
    >
      <Label>{t('inputs.machine.failedEnd.label')}</Label>
      <Description>{t('inputs.machine.failedEnd.description')}</Description>
      {ACTIONS.map((action) => (
        <Radio key={action} value={action} data-cy={`resource-edit-modal-failed-session-end-${action}`}>
          <Radio.Content>
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <span className="flex flex-col">
              <span className="text-small">{t(`inputs.machine.failedEnd.options.${action}.label`)}</span>
              <span className="text-tiny text-default-400">
                {t(`inputs.machine.failedEnd.options.${action}.description`)}
              </span>
            </span>
          </Radio.Content>
        </Radio>
      ))}
    </RadioGroup>
  );
}
