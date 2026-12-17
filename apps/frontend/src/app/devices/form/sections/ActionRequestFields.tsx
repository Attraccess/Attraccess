import { HttpRequestFields } from '../fields/HttpRequestFields';
import { TemplateInput } from '../fields/TemplateInput';
import type { DraftAction, DraftArgument } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';

interface ActionRequestFieldsProps {
  path: string;
  request: DraftAction['request'];
  inputs: readonly DraftArgument[];
  onChange: (request: DraftAction['request']) => void;
}

/** What an action sends: a message on a topic, or a request to an address. */
export function ActionRequestFields({ path, request, inputs, onChange }: Readonly<ActionRequestFieldsProps>) {
  const { t } = useFormTranslations();
  if (request.kind === 'mqtt') {
    return (
      <>
        <TemplateInput
          path={`${path}.topic`}
          label={t('actions.topic')}
          description={t('actions.topicHint')}
          value={request.topic}
          inputs={inputs}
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
      </>
    );
  }
  return (
    <HttpRequestFields
      path={path}
      request={request}
      inputs={inputs}
      onChange={(patch) => onChange({ ...request, ...patch })}
    />
  );
}
