import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import type { DraftMqttSource } from '../model/mqttDraft';
import { useFormTranslations } from '../useFormTranslations';
import type { SourceFieldsProps } from './itemParts';

/** Where a state of an MQTT device comes from: a topic the device reports on. */
export function MqttStateSourceFields({ path, source, onChange }: Readonly<SourceFieldsProps<DraftMqttSource>>) {
  const { t } = useFormTranslations();
  return (
    <SuggestingTextInput
      path={`${path}.topic`}
      label={t('states.topic')}
      source={{ kind: 'topics' }}
      description={t('states.topicHint')}
      value={source.topic}
      onChange={(topic) => onChange({ ...source, topic })}
    />
  );
}
