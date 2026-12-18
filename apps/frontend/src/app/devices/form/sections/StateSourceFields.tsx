import { HttpRequestFields } from '../fields/HttpRequestFields';
import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import type { DraftState } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';

interface StateSourceFieldsProps {
  path: string;
  source: DraftState['source'];
  onChange: (source: DraftState['source']) => void;
}

/** Where a state comes from: a topic the device reports on, or an address that is asked again and again. */
export function StateSourceFields({ path, source, onChange }: Readonly<StateSourceFieldsProps>) {
  const { t } = useFormTranslations();
  return source.kind === 'mqtt' ? (
    <SuggestingTextInput
      path={`${path}.topic`}
      label={t('states.topic')}
      source={{ connectionId: source.connectionId, kind: 'topics' }}
      description={t('states.topicHint')}
      value={source.topic}
      onChange={(topic) => onChange({ ...source, topic })}
    />
  ) : (
    <HttpRequestFields path={path} request={source} onChange={(patch) => onChange({ ...source, ...patch })} />
  );
}
