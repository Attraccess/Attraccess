import { Alert, AlertContent, AlertDescription, Form, Spinner } from '@heroui/react';
import { Button, ConfirmableButton, LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ScadaPersonalData,
  useScadaFeedGet,
  useScadaFeedGetKey,
  useScadaFeedRegeneratePseudonymSecret,
  useScadaFeedStatusKey,
  useScadaFeedUpdate,
  type ScadaFeedDto,
  type UpdateScadaFeedDto,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Select } from '../../../../components/select';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorMessage } from '../../../../utils/apiError';
import { ScadaCategoryCheckboxes } from './ScadaCategoryCheckboxes';
import { ScadaIdField } from './ScadaIdField';
import { isSparkplugId } from './sparkplugId';
import en from './en.json';
import de from './de.json';

const toSettings = ({ plugins: _plugins, ...settings }: ScadaFeedDto): UpdateScadaFeedDto => settings;

export function ScadaFeedForm({ mqttServerId }: Readonly<{ mqttServerId: number }>) {
  const { t } = useTranslations({ en, de });
  const { success, error: showError } = useToastMessage();
  const queryClient = useQueryClient();
  const path = { serverId: mqttServerId };
  const { data: feed, isError } = useScadaFeedGet({ path });
  const [form, setForm] = useState<UpdateScadaFeedDto | null>(null);

  // Loaded once: a refetch must not throw away what is being edited.
  useEffect(() => {
    if (feed) setForm((current) => current ?? toSettings(feed));
  }, [feed]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: [useScadaFeedGetKey] });
    queryClient.invalidateQueries({ queryKey: [useScadaFeedStatusKey] });
  };
  const failed = (err: Error) => showError({ title: t('saveFailed'), description: getApiErrorMessage(err) });
  const update = useScadaFeedUpdate(undefined, {
    onSuccess: () => {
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

  if (isError) {
    return (
      <Alert status="danger">
        <Alert.Indicator />
        <AlertContent>
          <AlertDescription>{t('loadFailed')}</AlertDescription>
        </AlertContent>
      </Alert>
    );
  }
  if (!feed || !form) return <Spinner color="accent" />;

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
      <LabeledSwitch isSelected={form.enabled} onChange={(enabled) => change({ enabled })} data-cy="scada-feed-enabled">
        {t('enabled')}
      </LabeledSwitch>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <ScadaIdField
          label={t('groupId')}
          value={form.groupId}
          onChange={(groupId) => change({ groupId })}
          isRequired
          data-cy="scada-feed-group-id"
        />
        <ScadaIdField
          label={t('edgeNodeId')}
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
        plugins={feed.plugins}
        onChange={change}
      />

      <Select
        label={t('personalData')}
        description={t('personalDataDescription')}
        value={form.personalData}
        onChange={(key) => change({ personalData: key as ScadaPersonalData })}
        items={Object.values(ScadaPersonalData).map((value) => ({
          key: value,
          label: t(`personalDataOptions.${value}`),
        }))}
        data-cy="scada-feed-personal-data"
      />

      <div className="flex flex-wrap justify-end gap-3">
        {form.personalData === ScadaPersonalData.PSEUDONYM && (
          <ConfirmableButton
            label={t('regenerateSecret')}
            status="warning"
            confirm={{ title: t('regenerateSecretTitle'), message: t('regenerateSecretMessage') }}
            onConfirm={() => regenerate.mutateAsync({ path })}
            isPending={regenerate.isPending}
            data-cy="scada-feed-regenerate-secret"
          />
        )}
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
