import { PasswordInput } from '@attraccess/plugins-frontend-ui';
import { Description, Label, Radio, RadioGroup } from '@heroui/react';
import { useShellyTranslations } from '../../i18n';
import { TextFieldRow } from '../../shared/TextFieldRow';
import type { MqttCredentialsMode, MqttFormValues } from './mqttForm';
import type { ProvisioningAvailability } from './useProvisioningAvailability';

/**
 * Manual credentials (typed by the admin) or a broker user created automatically through the selected server's
 * credential provisioning. Automatic is offered only for a selected server with exactly one provider.
 */
export function MqttCredentialsFields({
  values,
  onChange,
  availability,
  provisioningUsername,
  currentUsername,
  isDisabled,
}: {
  values: Pick<MqttFormValues, 'mode' | 'username' | 'password'>;
  onChange: (patch: Partial<MqttFormValues>) => void;
  /** Whether the selected Attraccess MQTT server can create broker users. */
  availability: ProvisioningAvailability;
  provisioningUsername: string | null;
  /** The broker user the device has now (MQTT on), or null. An empty password keeps its password only for that user. */
  currentUsername: string | null;
  isDisabled?: boolean;
}) {
  const { t } = useShellyTranslations();
  const keepsPassword = !!currentUsername && values.username.trim() === currentUsername;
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
            placeholder={keepsPassword ? t('mqtt.credentials.keepPassword') : undefined}
            description={
              keepsPassword ? t('mqtt.credentials.passwordDescription') : t('mqtt.credentials.passwordRequired')
            }
            autoComplete="new-password"
            isDisabled={isDisabled}
            data-cy="shelly-mqtt-password"
          />
        </>
      ) : (
        <div className="sh:flex sh:flex-col sh:gap-1">
          {provisioningUsername && (
            <p className="sh:text-sm">
              {t('mqtt.credentials.generatedUsername')}:{' '}
              <code data-cy="shelly-mqtt-generated-username">{provisioningUsername}</code>
            </p>
          )}
          <p className="sh:text-sm sh:text-muted">{t('mqtt.credentials.generatedDescription')}</p>
        </div>
      )}
    </div>
  );
}
