import { HeadersEditor } from '../fields/HeadersEditor';
import { MoreSettings } from '../fields/MoreSettings';
import { TextInput } from '../fields/TextInput';
import type { DraftHttpConnection } from '../model/httpDraft';
import { ConnectionTrial } from '../trials/ConnectionTrial';
import { useFormTranslations } from '../useFormTranslations';
import { LoginFields } from './LoginFields';

interface HttpConnectionFieldsProps {
  path: string;
  connection: DraftHttpConnection;
  onChange: (patch: Partial<DraftHttpConnection>) => void;
}

/** One address of an HTTP device: where it is, how to log in, and which headers go with every request. */
export function HttpConnectionFields({ path, connection, onChange }: Readonly<HttpConnectionFieldsProps>) {
  const { t } = useFormTranslations();
  return (
    <>
      <TextInput
        path={`${path}.baseUrl`}
        label={t('connections.baseUrl')}
        description={t('connections.baseUrlHint')}
        value={connection.baseUrl}
        onChange={(baseUrl) => onChange({ baseUrl })}
      />
      <LoginFields path={`${path}.login`} login={connection.login} onChange={(login) => onChange({ login })} />
      <MoreSettings paths={[`${path}.headers`]}>
        <HeadersEditor
          path={`${path}.headers`}
          headers={connection.headers}
          onChange={(headers) => onChange({ headers })}
        />
      </MoreSettings>
      {/* A result only counts for what was tested. */}
      <ConnectionTrial key={JSON.stringify(connection)} connectionId={connection.id} />
    </>
  );
}
