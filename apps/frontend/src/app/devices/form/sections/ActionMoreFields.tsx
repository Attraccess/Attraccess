import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { HeadersEditor } from '../fields/HeadersEditor';
import { KeyInput } from '../fields/KeyInput';
import { MoreSettings } from '../fields/MoreSettings';
import { NumberInput } from '../fields/NumberInput';
import type { DraftAction } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import { MqttSendFields } from './MqttSendFields';

const FIELDS = ['key', 'timeoutSeconds', 'request.headers', 'request.qos', 'request.retain', 'request.reply'];

interface ActionMoreFieldsProps {
  path: string;
  action: DraftAction;
  onChange: (patch: Partial<DraftAction>) => void;
}

export function ActionMoreFields({ path, action, onChange }: Readonly<ActionMoreFieldsProps>) {
  const { t } = useFormTranslations();
  const { request, waitForAnswer, timeoutSeconds } = action;
  return (
    <MoreSettings paths={FIELDS.map((field) => `${path}.${field}`)}>
      {request.kind === 'mqtt' ? (
        <MqttSendFields
          path={`${path}.request`}
          request={request}
          inputs={action.arguments}
          onChange={(next) => onChange({ request: next })}
        />
      ) : (
        <HeadersEditor
          path={`${path}.request.headers`}
          headers={request.headers}
          inputs={action.arguments}
          onChange={(headers) => onChange({ request: { ...request, headers } })}
        />
      )}
      <div>
        <LabeledSwitch isSelected={waitForAnswer} onChange={(next) => onChange({ waitForAnswer: next })}>
          {t('actions.waitForAnswer')}
        </LabeledSwitch>
        <p className="mt-1 text-xs text-muted">{t('actions.waitForAnswerHint')}</p>
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <NumberInput
          path={`${path}.timeoutSeconds`}
          label={t('actions.timeoutSeconds')}
          description={t('actions.timeoutSecondsHint')}
          value={timeoutSeconds}
          minValue={1}
          isInteger
          onChange={(next) => onChange({ timeoutSeconds: next })}
        />
        <KeyInput path={`${path}.key`} item={action} onChange={onChange} />
      </div>
    </MoreSettings>
  );
}
