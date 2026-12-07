import { PasswordInput } from '@attraccess/plugins-frontend-ui';
import { Description, Input, Label, Radio, RadioGroup, TextField } from '@heroui/react';
import { useShellyTranslations } from '../../i18n';
import { TextFieldRow } from '../../shared/TextFieldRow';
import type { MqttCredentialsMode, MqttFormValues } from './mqttForm';
import { useProvisioningAvailability } from './useProvisioningAvailability';

/**
 * Manual credentials (typed by the admin) or a broker user created automatically through the selected server's
 * credential provisioning. Automatic is offered only for a selected server with exactly one provider.
 */
export function MqttCredentialsFields({
  values,
  onChange,
  serverId,
  provisioningUsername,
  deviceHasUser,
  isDisabled,
}: {
  values: Pick<MqttFormValues, 'mode' | 'username' | 'password'>;
  onChange: (patch: Partial<MqttFormValues>) => void;
  serverId: number | null;
  provisioningUsername: string | null;
  /** The device already has a broker user, so an empty password keeps its current one. */
  deviceHasUser: boolean;
  isDisabled?: boolean;
}) {
  const { t } = useShellyTranslations();
  const availability = useProvisioningAvailability(serverId);
  const autoAvailable = availability.status === 'available';
  const autoReason =
    availability.status === 'none'
      ? t('mqtt.credentials.autoNeedsServer')
      : availability.status === 'loading'
        ? t('mqtt.credentials.autoChecking')
        : availability.status === 'unavailable'
          ? t('mqtt.credentials.autoUnavailable')
          : t('mqtt.credentials.autoDescription', { provider: availability.providerName ?? '' });

  return (
    <div className="sh:flex sh:flex-col sh:gap-3">
      <RadioGroup
        value={values.mode}
        onChange={(mode) => onChange({ mode: mode as MqttCredentialsMode })}
        isDisabled={isDisabled}
        data-cy="shelly-mqtt-credentials-mode"
      >
        <Label>{t('mqtt.credentials.label')}</Label>
        <Radio value="manual" data-cy="shelly-mqtt-credentials-manual">
          <Radio.Content>
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <Label>{t('mqtt.credentials.manual')}</Label>
          </Radio.Content>
        </Radio>
        <Radio value="provision" isDisabled={!autoAvailable} data-cy="shelly-mqtt-credentials-provision">
          <Radio.Content>
            <Radio.Control>
              <Radio.Indicator />
            </Radio.Control>
            <div className="sh:flex sh:flex-col">
              <Label>{t('mqtt.credentials.auto')}</Label>
              <Description data-cy="shelly-mqtt-credentials-auto-reason">{autoReason}</Description>
            </div>
          </Radio.Content>
        </Radio>
      </RadioGroup>

      {values.mode === 'manual' ? (
        <>
          <TextFieldRow
            label={t('mqtt.credentials.username')}
            value={values.username}
            onChange={(username) => onChange({ username })}
            isDisabled={isDisabled}
            dataCy="shelly-mqtt-username"
          />
          <PasswordInput
            label={t('mqtt.credentials.password')}
            value={values.password}
            onChange={(password) => onChange({ password })}
            placeholder={deviceHasUser ? t('mqtt.credentials.keepPassword') : undefined}
            description={t('mqtt.credentials.passwordDescription')}
            autoComplete="new-password"
            isDisabled={isDisabled}
            data-cy="shelly-mqtt-password"
          />
        </>
      ) : (
        <TextField value={provisioningUsername ?? ''} isReadOnly isDisabled={isDisabled}>
          <Label>{t('mqtt.credentials.generatedUsername')}</Label>
          <Input data-cy="shelly-mqtt-generated-username" />
          <Description>{t('mqtt.credentials.generatedDescription')}</Description>
        </TextField>
      )}
    </div>
  );
}
