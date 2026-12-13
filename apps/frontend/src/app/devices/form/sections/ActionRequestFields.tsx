import { ConnectionSelect } from '../fields/ConnectionSelect';
import { HttpRequestFields } from '../fields/HttpRequestFields';
import { TemplateInput } from '../fields/TemplateInput';
import type { DraftAction, DraftArgument, DraftConnection } from '../model/draft';
import { requestOver } from '../model/newItems';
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
  const choose = (connection: DraftConnection | null) => {
    const next = requestOver(connection);
    if (request.kind === 'mqtt') {
      return onChange(next.kind === 'mqtt' ? { ...request, connectionId: next.connectionId } : next);
    }
    onChange(next.kind === 'http' ? { ...request, connectionId: next.connectionId } : next);
  };
  return (
    <>
      <ConnectionSelect path={`${path}.connectionId`} value={request.connectionId} onChange={choose} />
      {request.kind === 'mqtt' ? (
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
      ) : (
        <HttpRequestFields
          path={path}
          request={request}
          inputs={inputs}
          onChange={(patch) => onChange({ ...request, ...patch })}
        />
      )}
    </>
  );
}
