import { useDeviceForm } from '../DeviceFormContext';
import { HttpRequestFields } from '../fields/HttpRequestFields';
import { RecentPayloads } from '../fields/RecentPayloads';
import { TemplateInput } from '../fields/TemplateInput';
import type { DraftAction, DraftArgument } from '../model/draft';
import { useRecentPayloads } from '../samples/useRecentPayloads';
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
  const { clearIssue } = useDeviceForm();
  const payloads = useRecentPayloads(request.connectionId, request.kind === 'mqtt' ? request.topic : '');
  if (request.kind === 'mqtt') {
    return (
      <>
        <TemplateInput
          path={`${path}.topic`}
          label={t('actions.topic')}
          description={t('actions.topicHint')}
          value={request.topic}
          inputs={inputs}
          source={{ connectionId: request.connectionId, kind: 'topics' }}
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
  return (
    <HttpRequestFields
      path={path}
      request={request}
      inputs={inputs}
      onChange={(patch) => onChange({ ...request, ...patch })}
    />
  );
}
