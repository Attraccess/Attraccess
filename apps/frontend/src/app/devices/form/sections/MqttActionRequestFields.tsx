import { useDeviceForm } from '../DeviceFormContext';
import { RecentPayloads } from '../fields/RecentPayloads';
import { TemplateInput } from '../fields/TemplateInput';
import type { DraftMqttRequest } from '../model/mqttDraft';
import { useRecentPayloads } from '../samples/useRecentPayloads';
import { useFormTranslations } from '../useFormTranslations';
import type { RequestFieldsProps } from './itemParts';

/** What an action of an MQTT device sends: a message on a topic, or one of the last ones seen there. */
export function MqttActionRequestFields(props: Readonly<RequestFieldsProps<DraftMqttRequest>>) {
  const { path, request, inputs, onChange } = props;
  const { t } = useFormTranslations();
  const { clearIssue } = useDeviceForm();
  const payloads = useRecentPayloads(request.topic);
  return (
    <>
      <TemplateInput
        path={`${path}.topic`}
        label={t('actions.topic')}
        description={t('actions.topicHint')}
        value={request.topic}
        inputs={inputs}
        source={{ kind: 'topics' }}
        onChange={(topic) => onChange({ ...request, topic })}
      />
      <TemplateInput
        path={`${path}.payload`}
        label={t('actions.payload')}
        value={request.payload}
        inputs={inputs}
        isMultiline
        onChange={(payload) => onChange({ ...request, payload })}
      />
      <RecentPayloads
        payloads={payloads}
        onPick={(payload) => {
          clearIssue(`${path}.payload`);
          onChange({ ...request, payload });
        }}
      />
    </>
  );
}
