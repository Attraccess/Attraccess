import { ConnectionSelect } from '../fields/ConnectionSelect';
import { HttpRequestFields } from '../fields/HttpRequestFields';
import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import type { DraftConnection, DraftState } from '../model/draft';
import { sourceOver } from '../model/newItems';
import { useTopicSuggestions } from '../samples/useTopicSuggestions';
import { useFormTranslations } from '../useFormTranslations';

interface StateSourceFieldsProps {
  path: string;
  source: DraftState['source'];
  onChange: (source: DraftState['source']) => void;
}

/** Where a state comes from: a topic the device reports on, or an address that is asked again and again. */
export function StateSourceFields({ path, source, onChange }: Readonly<StateSourceFieldsProps>) {
  const { t } = useFormTranslations();
  const topics = useTopicSuggestions(source.connectionId);
  const choose = (connection: DraftConnection | null) => {
    const next = sourceOver(connection);
    if (source.kind === 'mqtt') {
      return onChange(next.kind === 'mqtt' ? { ...source, connectionId: next.connectionId } : next);
    }
    onChange(next.kind === 'http' ? { ...source, connectionId: next.connectionId } : next);
  };
  return (
    <>
      <ConnectionSelect path={`${path}.connectionId`} value={source.connectionId} onChange={choose} />
      {source.kind === 'mqtt' ? (
        <SuggestingTextInput
          path={`${path}.topic`}
          label={t('states.topic')}
          suggestions={topics}
          description={t('states.topicHint')}
          value={source.topic}
          onChange={(topic) => onChange({ ...source, topic })}
        />
      ) : (
        <HttpRequestFields path={path} request={source} onChange={(patch) => onChange({ ...source, ...patch })} />
      )}
    </>
  );
}
