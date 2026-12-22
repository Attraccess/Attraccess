import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { Input, Label, TextField } from '@heroui/react';
import { Select } from '../../../../components/select/index';
import type { MqttServerFormValues } from './serverForm';
import { useEditorTranslations } from './useEditorTranslations';

const QOS_LEVELS = [0, 1, 2] as const;

interface AdvancedFieldsProps {
  values: MqttServerFormValues;
  onChange: (patch: Partial<MqttServerFormValues>) => void;
  dataCyPrefix: string;
}

/** Client ID and the QoS and retain defaults. They sit in a collapsed section, on the edit page and in the wizard. */
export function AdvancedFields({ values, onChange, dataCyPrefix }: Readonly<AdvancedFieldsProps>) {
  const { t } = useEditorTranslations();
  const qosItems = QOS_LEVELS.map((level) => ({ key: String(level), label: t(`fields.qosOption.${level}`) }));

  return (
    <div className="flex flex-col gap-4 w-full">
      <TextField value={values.clientId ?? ''} onChange={(clientId) => onChange({ clientId })} className="w-full">
        <Label>{t('fields.clientId')}</Label>
        <Input
          name="clientId"
          placeholder={t('fields.clientIdPlaceholder')}
          data-cy={`${dataCyPrefix}-client-id-input`}
        />
      </TextField>

      <Select
        label={t('fields.publishQos')}
        value={String(values.defaultPublishQos ?? 0)}
        onChange={(key) => onChange({ defaultPublishQos: Number(key) })}
        data-cy={`${dataCyPrefix}-default-publish-qos-input`}
        items={qosItems}
      />

      <LabeledSwitch
        name="defaultPublishRetain"
        isSelected={!!values.defaultPublishRetain}
        onChange={(defaultPublishRetain) => onChange({ defaultPublishRetain })}
        data-cy={`${dataCyPrefix}-default-publish-retain-checkbox`}
      >
        {t('fields.publishRetain')}
      </LabeledSwitch>

      <Select
        label={t('fields.subscribeQos')}
        value={String(values.defaultSubscribeQos ?? 0)}
        onChange={(key) => onChange({ defaultSubscribeQos: Number(key) })}
        data-cy={`${dataCyPrefix}-default-subscribe-qos-input`}
        items={qosItems}
      />
    </div>
  );
}
