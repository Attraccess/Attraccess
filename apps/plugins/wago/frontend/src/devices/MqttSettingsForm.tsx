import { Button, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { Description, FieldGroup, Fieldset, Form, Label, ListBox, Select } from '@heroui/react';
import type { Key } from '@heroui/react';
import { useEffect, useId, useState } from 'react';
import { useMqttServersQuery, useSettingsQuery, useUpdateSettingsMutation } from '../api/queries';
import { useWagoTranslations } from '../i18n';

const NO_DEFAULT = 'none';

/** The plugin-wide WAGO settings, shown in the WAGO section of the system settings. */
export function MqttSettingsForm() {
  const { t } = useWagoTranslations();
  const settingsQuery = useSettingsQuery();
  const serversQuery = useMqttServersQuery();
  const updateSettingsMutation = useUpdateSettingsMutation();
  const [defaultServerId, setDefaultServerId] = useState<Key>(NO_DEFAULT);
  const descriptionId = useId();

  useEffect(() => {
    setDefaultServerId(settingsQuery.data?.defaultMqttServerId?.toString() ?? NO_DEFAULT);
  }, [settingsQuery.data]);

  function save() {
    updateSettingsMutation.mutate(defaultServerId === NO_DEFAULT ? null : Number(defaultServerId));
  }

  const isLoading = settingsQuery.isPending || serversQuery.isPending;
  const error = settingsQuery.isError ? settingsQuery.error : serversQuery.isError ? serversQuery.error : null;
  const errorMessage = (value: unknown) => (value instanceof Error ? value.message : t('common.retry'));

  return (
    <Form
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Fieldset>
        <Description id={descriptionId}>{t('settings.description')}</Description>
        <FieldGroup>
          {isLoading ? (
            <TableDataLoadingIndicator />
          ) : error ? (
            <StatusAlert status="danger">{errorMessage(error)}</StatusAlert>
          ) : (
            <Select
              name="defaultMqttServerId"
              aria-describedby={descriptionId}
              placeholder={t('settings.select')}
              value={defaultServerId}
              onChange={(value) => {
                updateSettingsMutation.reset();
                setDefaultServerId(value ?? NO_DEFAULT);
              }}
            >
              <Label>{t('settings.server')}</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  <ListBox.Item id={NO_DEFAULT} textValue={t('settings.none')}>
                    {t('settings.none')}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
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
              {serversQuery.data?.length === 0 && <Description>{t('settings.empty')}</Description>}
            </Select>
          )}
          {updateSettingsMutation.isError && (
            <StatusAlert status="danger">{errorMessage(updateSettingsMutation.error)}</StatusAlert>
          )}
          {updateSettingsMutation.isSuccess && <StatusAlert status="success">{t('deviceUi.mqtt.saved')}</StatusAlert>}
        </FieldGroup>
        <Fieldset.Actions>
          <Button type="submit" isDisabled={isLoading || error !== null} isPending={updateSettingsMutation.isPending}>
            {t('settings.save')}
          </Button>
        </Fieldset.Actions>
      </Fieldset>
    </Form>
  );
}
