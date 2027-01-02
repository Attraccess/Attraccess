import { Checkbox, Description, Form, Spinner } from '@heroui/react';
import {
  Button,
  ConfirmableButton,
  LabeledSwitch,
  StatusAlert,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import {
  ScadaPersonalData,
  useScadaFeedGet,
  useScadaFeedGetKey,
  useScadaFeedRegeneratePseudonymSecret,
  useScadaFeedStatusKey,
  useScadaFeedUpdate,
  type UpdateScadaFeedDto,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Select } from '../../../../components/select';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { ScadaCategoryCheckboxes } from './ScadaCategoryCheckboxes';
import { ScadaFeedUnsavedChangesGuard } from './ScadaFeedUnsavedChangesGuard';
import { ScadaIdField } from './ScadaIdField';
import { sameSettings, toSettings } from './scadaFeedSettings';
import { isSparkplugId } from './sparkplugId';
import en from './en.json';
import de from './de.json';

export function ScadaFeedForm({ mqttServerId }: Readonly<{ mqttServerId: number }>) {
  const { t } = useTranslations({ en, de });
  const { success, error: showError, licenseRefusal } = useToastMessage();
  const queryClient = useQueryClient();
  const path = { serverId: mqttServerId };
  const { data: feed, isError, refetch } = useScadaFeedGet({ path });
  const [form, setForm] = useState<UpdateScadaFeedDto | null>(null);
  // What the API has stored: what was loaded, then what was saved.
  const [saved, setSaved] = useState<UpdateScadaFeedDto | null>(null);

  // Loaded once: a refetch must not throw away what is being edited.
  useEffect(() => {
    if (!feed) return;
    setForm((current) => current ?? toSettings(feed));
    setSaved((current) => current ?? toSettings(feed));
  }, [feed]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: [useScadaFeedGetKey] });
    queryClient.invalidateQueries({ queryKey: [useScadaFeedStatusKey] });
  };
  const failed = (err: Error) => {
    if (licenseRefusal(err)) return;
    showError({ title: t('saveFailed'), description: getApiErrorMessage(err) });
  };
  const update = useScadaFeedUpdate(undefined, {
    onSuccess: (_data, variables) => {
      setSaved(variables.body);
      invalidate();
      success({ title: t('saved') });
    },
    onError: failed,
  });
  const regenerate = useScadaFeedRegeneratePseudonymSecret(undefined, {
    onSuccess: () => {
      invalidate();
      success({ title: t('secretRegenerated') });
    },
    onError: failed,
  });

  // Only when the feed was never loaded: a failed refresh must not take away what is being edited.
  if (isError && !feed) {
    return (
      <div className="flex flex-col gap-2">
        <StatusAlert status="danger" data-cy="scada-feed-load-error">
          {t('loadFailed')}
        </StatusAlert>
        <div>
          <Button variant="secondary" onPress={() => void refetch()} data-cy="scada-feed-retry">
            {t('retry')}
          </Button>
        </div>
      </div>
    );
  }
  if (!feed || !form || !saved) return <Spinner color="accent" />;

  const change = (patch: Partial<UpdateScadaFeedDto>) => setForm({ ...form, ...patch });
  const valid =
    isSparkplugId(form.groupId) &&
    isSparkplugId(form.edgeNodeId) &&
    (!form.primaryHostId || isSparkplugId(form.primaryHostId));

  return (
    <Form
      className="flex flex-col gap-4"
      data-cy="scada-feed-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) update.mutate({ path, body: { ...form, primaryHostId: form.primaryHostId || null } });
      }}
    >
      <ScadaFeedUnsavedChangesGuard isDirty={!sameSettings(form, saved)} />
      <LabeledSwitch isSelected={form.enabled} onChange={(enabled) => change({ enabled })} data-cy="scada-feed-enabled">
        {t('enabled')}
      </LabeledSwitch>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <ScadaIdField
          label={t('groupId')}
          description={t('groupIdDescription')}
          value={form.groupId}
          onChange={(groupId) => change({ groupId })}
          isRequired
          data-cy="scada-feed-group-id"
        />
        <ScadaIdField
          label={t('edgeNodeId')}
          description={t('edgeNodeIdDescription')}
          value={form.edgeNodeId}
          onChange={(edgeNodeId) => change({ edgeNodeId })}
          isRequired
          data-cy="scada-feed-edge-node-id"
        />
        <ScadaIdField
          label={t('primaryHostId')}
          description={t('primaryHostIdDescription')}
          value={form.primaryHostId ?? ''}
          onChange={(primaryHostId) => change({ primaryHostId })}
          data-cy="scada-feed-primary-host-id"
        />
      </div>

      <ScadaCategoryCheckboxes
        categories={form.categories}
        pluginCategories={form.pluginCategories}
        savedPluginCategories={saved.pluginCategories}
        plugins={feed.plugins}
        onChange={change}
      />

      <div className="flex flex-col gap-3">
        <Select
          label={t('personalData')}
          description={`${t('personalDataDescription')} ${t('personalDataNeeds')}`}
          value={form.personalData}
          onChange={(key) => change({ personalData: key as ScadaPersonalData })}
          items={Object.values(ScadaPersonalData).map((value) => ({
            key: value,
            label: t(`personalDataOptions.${value}`),
            description: t(`personalDataOptionDescriptions.${value}`),
          }))}
          data-cy="scada-feed-personal-data"
        />
        {/* The secret only matters for pseudonyms the feed already publishes, not for an unsaved choice. */}
        {saved.personalData === ScadaPersonalData.PSEUDONYM && (
          <div>
            <ConfirmableButton
              label={t('regenerateSecret')}
              status="warning"
              confirm={{ title: t('regenerateSecretTitle'), message: t('regenerateSecretMessage') }}
              onConfirm={() => regenerate.mutateAsync({ path })}
              isPending={regenerate.isPending}
              data-cy="scada-feed-regenerate-secret"
            />
          </div>
        )}
      </div>

      <Checkbox
        isSelected={form.publishValuesAfterBirth ?? true}
        onChange={(publishValuesAfterBirth) => change({ publishValuesAfterBirth })}
        data-cy="scada-feed-publish-values-after-birth"
      >
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
          {t('publishValuesAfterBirth')}
        </Checkbox.Content>
        <Description>{t('publishValuesAfterBirthDescription')}</Description>
      </Checkbox>

      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          isDisabled={!valid}
          isPending={update.isPending}
          data-cy="scada-feed-save"
        >
          {t('save')}
        </Button>
      </div>
    </Form>
  );
}
