import { Button, ConfirmableButton, LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import {
  type PluginUpdatePolicyDto,
  UsePluginControllerUpdatePolicyKeyFn,
  usePluginControllerSetUpdatePolicy,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Select } from '../../../../../components/select/index';
import { useToastMessage } from '../../../../../components/toastProvider';
import { usePluginsTranslations } from '../usePluginsTranslations';
import { NextUpdateWindow } from './NextUpdateWindow';
import { UpdateScheduleFields } from './UpdateScheduleFields';
import {
  changesUpdatePolicy,
  toUpdatePolicyBody,
  toUpdatePolicyForm,
  type UpdatePolicyForm,
  updatePolicyFormErrors,
  withCompleteSchedule,
} from './updatePolicyForm';

const STEPS = ['patch', 'minor', 'follow'] as const;

interface Props {
  policy: PluginUpdatePolicyDto;
}

/** Edits the stored policy. Switching automatic updates on is confirmed, because it lets the host restart on its own. */
export function AutomaticUpdatesForm({ policy }: Props) {
  const { t } = usePluginsTranslations();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<UpdatePolicyForm | null>(null);
  const { mutateAsync: savePolicy, isPending } = usePluginControllerSetUpdatePolicy();

  const saved = toUpdatePolicyForm(policy);
  const form = draft ?? saved;
  const errors = updatePolicyFormErrors(form);
  const isValid = Object.keys(errors).length === 0;
  const isChanged = changesUpdatePolicy(form, saved);
  const switchesOn = form.automaticUpdates && !policy.automaticUpdates;
  const change = (changes: Partial<UpdatePolicyForm>) => setDraft({ ...form, ...changes });

  const save = async () => {
    try {
      const saved = await savePolicy({ body: toUpdatePolicyBody(form) });
      queryClient.setQueryData(UsePluginControllerUpdatePolicyKeyFn(), saved);
      setDraft(null);
      toast.success({ title: t('autoUpdates.saved') });
    } catch (error) {
      toast.error({ title: t('autoUpdates.saveError') });
      // Keeps the confirmation open for another try.
      throw error;
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <LabeledSwitch
        isSelected={form.checksEnabled}
        onChange={(checksEnabled) => change({ checksEnabled })}
        isDisabled={isPending}
        data-cy="plugins-auto-updates-checks-switch"
      >
        <span>{t('autoUpdates.checks')}</span>
      </LabeledSwitch>
      <LabeledSwitch
        isSelected={form.automaticUpdates}
        onChange={(automaticUpdates) =>
          setDraft(
            automaticUpdates
              ? { ...form, automaticUpdates }
              : withCompleteSchedule({ ...form, automaticUpdates }, saved),
          )
        }
        isDisabled={isPending}
        data-cy="plugins-auto-updates-switch"
      >
        <span>{t('autoUpdates.enabled')}</span>
      </LabeledSwitch>
      {/* Also while automatic updates are off: the step limits which updates are announced. */}
      <Select
        className="max-w-sm"
        label={t('autoUpdates.step')}
        description={t('autoUpdates.stepHint')}
        value={form.mode}
        onChange={(mode) => change({ mode: mode as UpdatePolicyForm['mode'] })}
        items={STEPS.map((step) => ({ key: step, label: t(`autoUpdates.steps.${step}`) }))}
        isDisabled={isPending}
        data-cy="plugins-auto-updates-step"
      />
      {form.automaticUpdates ? (
        <>
          {!form.checksEnabled ? <p className="text-sm text-warning">{t('autoUpdates.needsChecks')}</p> : null}
          <UpdateScheduleFields
            form={form}
            errors={errors}
            onChange={change}
            isDisabled={isPending}
            timeZone={policy.serverTimeZone}
          />
          {isValid && form.checksEnabled ? (
            <NextUpdateWindow schedule={toUpdatePolicyBody(form).schedule} timeZone={policy.serverTimeZone} />
          ) : null}
        </>
      ) : (
        <p className="text-sm text-muted">
          {t(form.checksEnabled ? 'autoUpdates.offHint' : 'autoUpdates.checksOffHint')}
        </p>
      )}
      {/* Wraps: the German labels do not fit side by side on a phone. */}
      <div className="flex flex-wrap gap-2">
        {switchesOn ? (
          <ConfirmableButton
            label={t('autoUpdates.turnOn')}
            status="warning"
            confirm={{
              title: t('autoUpdates.confirmTitle'),
              message: t('autoUpdates.confirmMessage'),
              // Short: the dialog's buttons sit in one row, which has to fit a phone.
              confirmLabel: t('autoUpdates.confirmAction'),
              cancelLabel: t('autoUpdates.cancel'),
              confirmDataCy: 'plugins-auto-updates-confirm-button',
            }}
            onConfirm={save}
            // With update checks off nothing would be installed, which the confirmation would claim.
            isDisabled={!isValid || !form.checksEnabled}
            isPending={isPending}
            buttonProps={{ variant: 'primary', size: 'sm' }}
            data-cy="plugins-auto-updates-save-button"
          />
        ) : (
          <Button
            variant="primary"
            size="sm"
            onPress={() => void save().catch(() => undefined)}
            isDisabled={!isChanged || !isValid}
            isPending={isPending}
            data-cy="plugins-auto-updates-save-button"
          >
            {t('autoUpdates.save')}
          </Button>
        )}
        {isChanged ? (
          <Button variant="ghost" size="sm" onPress={() => setDraft(null)} isDisabled={isPending}>
            {t('autoUpdates.discard')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
