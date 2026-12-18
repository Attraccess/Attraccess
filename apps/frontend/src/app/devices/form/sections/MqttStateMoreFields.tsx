import { NumberInput } from '../fields/NumberInput';
import { QosSelect } from '../fields/QosSelect';
import type { DraftMqttSource } from '../model/mqttDraft';
import { useFormTranslations } from '../useFormTranslations';
import type { SourceFieldsProps } from './itemParts';

/** How long a value of an MQTT device stays valid without a message, and how its messages are delivered. */
export function MqttStateMoreFields({ path, source, onChange }: Readonly<SourceFieldsProps<DraftMqttSource>>) {
  const { t } = useFormTranslations();
  return (
    <>
      <NumberInput
        path={`${path}.staleAfterMinutes`}
        label={t('states.staleAfterMinutes')}
        description={t('states.staleAfterMinutesHint')}
        value={source.staleAfterMinutes}
        minValue={1}
        isInteger
        onChange={(staleAfterMinutes) => onChange({ ...source, staleAfterMinutes })}
      />
      <QosSelect path={`${path}.qos`} value={source.qos} onChange={(qos) => onChange({ ...source, qos })} />
    </>
  );
}
