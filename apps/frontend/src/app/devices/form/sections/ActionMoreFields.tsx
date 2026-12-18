import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { KeyInput } from '../fields/KeyInput';
import { MoreSettings } from '../fields/MoreSettings';
import { NumberInput } from '../fields/NumberInput';
import type { DraftAction } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import type { ActionParts } from './itemParts';

const FIELDS = ['key', 'timeoutSeconds'];

interface ActionMoreFieldsProps<Request> {
  path: string;
  action: DraftAction<Request>;
  parts: Pick<ActionParts<Request>, 'MoreFields' | 'morePaths'>;
  onChange: (patch: Partial<DraftAction<Request>>) => void;
}

export function ActionMoreFields<Request>({ path, action, parts, onChange }: Readonly<ActionMoreFieldsProps<Request>>) {
  const { t } = useFormTranslations();
  const { request, waitForAnswer, timeoutSeconds } = action;
  const { MoreFields } = parts;
  return (
    <MoreSettings paths={[...FIELDS, ...parts.morePaths].map((field) => `${path}.${field}`)}>
      <MoreFields
        path={`${path}.request`}
        request={request}
        inputs={action.arguments}
        onChange={(next) => onChange({ request: next })}
      />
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
