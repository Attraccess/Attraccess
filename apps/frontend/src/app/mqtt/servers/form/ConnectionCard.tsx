import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { FieldError, Input, Label, TextField } from '@heroui/react';
import { FormCard } from './FormCard';
import { isValidPort, portToText, textToPort, type MqttServerFormValues } from './serverForm';
import { useEditorTranslations } from './useEditorTranslations';

interface ConnectionCardProps {
  values: MqttServerFormValues;
  onChange: (patch: Partial<MqttServerFormValues>) => void;
  /** Marks empty required fields and a bad port; before the first try only a typed port is checked. */
  showErrors: boolean;
  dataCyPrefix: string;
}

/** Name, address and whether the connection uses TLS. Shared by the edit page and the create wizard. */
export function ConnectionCard({ values, onChange, showErrors, dataCyPrefix }: Readonly<ConnectionCardProps>) {
  const { t } = useEditorTranslations();
  const portInvalid = !isValidPort(values.port) && (showErrors || portToText(values.port) !== '');

  return (
    <FormCard title={t('sections.connection')} data-cy={`${dataCyPrefix}-connection-card`}>
      <TextField
        value={values.name}
        onChange={(name) => onChange({ name })}
        isInvalid={showErrors && values.name.trim() === ''}
        className="w-full"
      >
        <Label>{t('fields.name')}</Label>
        <Input name="name" placeholder={t('fields.namePlaceholder')} required data-cy={`${dataCyPrefix}-name-input`} />
        <FieldError>{t('fields.nameRequired')}</FieldError>
      </TextField>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full">
        <TextField
          value={values.host}
          onChange={(host) => onChange({ host })}
          isInvalid={showErrors && values.host.trim() === ''}
          className="md:col-span-2"
        >
          <Label>{t('fields.host')}</Label>
          <Input
            name="host"
            placeholder={t('fields.hostPlaceholder')}
            required
            data-cy={`${dataCyPrefix}-host-input`}
          />
          <FieldError>{t('fields.hostRequired')}</FieldError>
        </TextField>

        <TextField
          value={portToText(values.port)}
          onChange={(text) => onChange({ port: textToPort(text) })}
          isInvalid={portInvalid}
        >
          <Label>{t('fields.port')}</Label>
          <Input
            name="port"
            type="number"
            min={1}
            max={65535}
            step={1}
            placeholder={t('fields.portPlaceholder')}
            required
            data-cy={`${dataCyPrefix}-port-input`}
          />
          <FieldError>{t('fields.portInvalid')}</FieldError>
        </TextField>
      </div>

      <LabeledSwitch
        name="useTls"
        isSelected={!!values.useTls}
        onChange={(useTls) => onChange({ useTls })}
        data-cy={`${dataCyPrefix}-use-tls-checkbox`}
      >
        {t('fields.useTls')}
      </LabeledSwitch>
    </FormCard>
  );
}
