import { CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS } from '@attraccess/application-models';
import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { NumberInput } from '../fields/NumberInput';
import { QosSelect } from '../fields/QosSelect';
import { SelectInput } from '../fields/SelectInput';
import { TemplateInput } from '../fields/TemplateInput';
import type { DraftArgument, DraftMqttRequest } from '../model/draft';
import { useTopicSuggestions } from '../samples/useTopicSuggestions';
import { useFormTranslations } from '../useFormTranslations';

const RETAIN = { default: null, yes: true, no: false } as const;
type Retain = keyof typeof RETAIN;
const RETAIN_KEYS = Object.keys(RETAIN) as Retain[];

interface MqttSendFieldsProps {
  path: string;
  request: DraftMqttRequest;
  inputs: readonly DraftArgument[];
  onChange: (request: DraftMqttRequest) => void;
}

/** How a message is sent, and whether the device answers it. */
export function MqttSendFields({ path, request, inputs, onChange }: Readonly<MqttSendFieldsProps>) {
  const { t } = useFormTranslations();
  const { qos, retain, reply } = request;
  const topics = useTopicSuggestions(request.connectionId);
  const setReply = (isOn: boolean) =>
    onChange({ ...request, reply: isOn ? { topic: '', timeoutSeconds: CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS } : null });
  return (
    <>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <QosSelect path={`${path}.qos`} value={qos} onChange={(next) => onChange({ ...request, qos: next })} />
        <SelectInput
          path={`${path}.retain`}
          label={t('actions.retain')}
          value={RETAIN_KEYS.find((key) => RETAIN[key] === retain)}
          items={RETAIN_KEYS.map((key) => ({ key, label: t(`actions.retainChoices.${key}`) }))}
          onChange={(key) => onChange({ ...request, retain: RETAIN[key] })}
        />
      </div>
      <div>
        <LabeledSwitch isSelected={reply !== null} onChange={setReply}>
          {t('actions.reply')}
        </LabeledSwitch>
        <p className="mt-1 text-xs text-muted">{t('actions.replyHint')}</p>
      </div>
      {reply && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <TemplateInput
            path={`${path}.reply.topic`}
            label={t('actions.replyTopic')}
            value={reply.topic}
            inputs={inputs}
            suggestions={topics}
            onChange={(topic) => onChange({ ...request, reply: { ...reply, topic } })}
          />
          <NumberInput
            path={`${path}.reply.timeoutSeconds`}
            label={t('actions.replySeconds')}
            value={reply.timeoutSeconds}
            minValue={1}
            isInteger
            onChange={(timeoutSeconds) => onChange({ ...request, reply: { ...reply, timeoutSeconds } })}
          />
        </div>
      )}
    </>
  );
}
