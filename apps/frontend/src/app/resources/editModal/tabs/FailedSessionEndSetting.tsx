import { Button, Description, Label, Radio, RadioGroup } from '@heroui/react';
import { FailedSessionEndAction, useResourceFailedSessionEndRule } from '@attraccess/react-query-client';
import { StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { EditorTabProps } from './props';
import en from '../resourceEditModal.en.json';
import de from '../resourceEditModal.de.json';

const ACTIONS = [
  FailedSessionEndAction.START_MAINTENANCE,
  FailedSessionEndAction.REQUEST_MAINTENANCE,
  FailedSessionEndAction.KEEP_RUNNING,
];

/**
 * What the machine does once its device kept a session from ending for the second time. The server ignores the choice
 * while an iPad has to be locked first; the field then shows what applies, and the stored choice is left as it is.
 */
export function FailedSessionEndSetting({
  formData,
  setField,
  resource,
}: Readonly<Pick<EditorTabProps, 'formData' | 'setField' | 'resource'>>) {
  const { t, language } = useTranslations({ en, de });
  const {
    data: rule,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useResourceFailedSessionEndRule({ path: { resourceId: resource?.id as number } }, undefined, {
    enabled: !!resource?.id,
  });
  const ipads = rule?.ipads ?? [];
  const isFixed = ipads.length > 0;
  const chosen = formData.failedSessionEndAction ?? FailedSessionEndAction.REQUEST_MAINTENANCE;

  return (
    <RadioGroup
      value={isFixed ? FailedSessionEndAction.KEEP_RUNNING : chosen}
      isDisabled={isFixed || isLoading}
      onChange={(value) => setField('failedSessionEndAction', value as FailedSessionEndAction)}
      data-cy="resource-edit-modal-failed-session-end"
    >
      <Label>{t('inputs.machine.failedEnd.label')}</Label>
      <Description>
        {t('inputs.machine.failedEnd.description')}
        {!isFixed && ` ${t('inputs.machine.failedEnd.choose')}`}
      </Description>
      {isError && (
        <div className="mt-2">
          <StatusAlert status="warning" title={t('inputs.machine.failedEnd.checkFailed')}>
            <Button size="sm" variant="secondary" isPending={isFetching} onPress={() => void refetch()}>
              {t('inputs.machine.failedEnd.retry')}
            </Button>
          </StatusAlert>
        </div>
      )}
      {isFixed && (
        <div className="mt-2">
          <StatusAlert
            status="accent"
            title={t(`inputs.machine.failedEnd.ipad.${ipads.length === 1 ? 'one' : 'many'}`, {
              names: new Intl.ListFormat(language, { type: 'conjunction' }).format(ipads.map(({ name }) => name)),
            })}
          />
        </div>
      )}
      {ACTIONS.map((action) => (
        <Radio key={action} value={action} data-cy={`resource-edit-modal-failed-session-end-${action}`}>
          <Radio.Content>
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <Label>{t(`inputs.machine.failedEnd.options.${action}.label`)}</Label>
          </Radio.Content>
          <Description>{t(`inputs.machine.failedEnd.options.${action}.description`)}</Description>
        </Radio>
      ))}
    </RadioGroup>
  );
}
