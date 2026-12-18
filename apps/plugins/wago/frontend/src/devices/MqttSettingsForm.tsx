import { Button, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { Form, Label, ListBox, Select } from '@heroui/react';
import type { Key } from '@heroui/react';
import { useEffect, useState } from 'react';
import { useMqttServersQuery, useSettingsQuery, useUpdateSettingsMutation } from '../api/queries';
import { useWagoTranslations } from '../i18n';

/** The plugin-wide WAGO settings, shown in the WAGO section of the system settings. */
export function MqttSettingsForm() {
  const { t } = useWagoTranslations();
  const settingsQuery = useSettingsQuery();
  const serversQuery = useMqttServersQuery();
  const updateSettingsMutation = useUpdateSettingsMutation();
  const [defaultServerId, setDefaultServerId] = useState<Key | null>(null);

  useEffect(() => {
    setDefaultServerId(settingsQuery.data?.defaultMqttServerId?.toString() ?? null);
  }, [settingsQuery.data]);

  function save() {
    updateSettingsMutation.mutate(defaultServerId === null ? null : Number(defaultServerId));
  }

  const isLoading = settingsQuery.isPending || serversQuery.isPending;
  const error = settingsQuery.isError ? settingsQuery.error : serversQuery.isError ? serversQuery.error : null;
  const errorMessage = (value: unknown) => (value instanceof Error ? value.message : t('common.retry'));

  return (
    <Form
      className="wg:flex wg:flex-col wg:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <p className="wg:text-sm wg:text-muted">{t('settings.description')}</p>
      {isLoading ? (
        <TableDataLoadingIndicator />
      ) : error ? (
        <StatusAlert status="danger">{errorMessage(error)}</StatusAlert>
      ) : (
        <Select
          className="wg:w-full"
          name="defaultMqttServerId"
          placeholder={t('settings.select')}
          value={defaultServerId}
          onChange={(value) => {
            updateSettingsMutation.reset();
            setDefaultServerId(value);
          }}
        >
          <Label>{t('settings.server')}</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox
              renderEmptyState={() => (
                <span className="wg:block wg:p-3 wg:text-sm wg:text-muted">{t('settings.empty')}</span>
              )}
            >
              {(serversQuery.data ?? []).map((server) => (
                <ListBox.Item key={server.id} id={server.id.toString()} textValue={server.name}>
                  <div className="wg:flex wg:flex-col">
                    <span>{server.name}</span>
                    <span className="wg:text-xs wg:text-muted">
                      {server.host}:{server.port}
                      {server.useTls ? ' (TLS)' : ''}
                    </span>
                  </div>
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      )}
      {updateSettingsMutation.isError && (
        <StatusAlert status="danger">{errorMessage(updateSettingsMutation.error)}</StatusAlert>
      )}
      {updateSettingsMutation.isSuccess && <StatusAlert status="success">{t('deviceUi.mqtt.saved')}</StatusAlert>}
      <div>
        <Button type="submit" isDisabled={isLoading || error !== null} isPending={updateSettingsMutation.isPending}>
          {t('settings.save')}
        </Button>
      </div>
    </Form>
  );
}
