import { Button } from '@attraccess/plugins-frontend-ui';
import { CableIcon, PlusIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { HeadersEditor } from '../fields/HeadersEditor';
import { MoreSettings } from '../fields/MoreSettings';
import { TextInput } from '../fields/TextInput';
import type { DraftHttpConnection } from '../model/draft';
import { newConnection } from '../model/newItems';
import { replaced } from '../model/replaced';
import { ConnectionTrial } from '../trials/ConnectionTrial';
import { useFormTranslations } from '../useFormTranslations';
import { FormSection } from './FormSection';
import { LoginFields } from './LoginFields';

/** The one address an HTTP device is reached at: where it is, how to log in, and which headers go with every request. */
export function HttpConnectionSection() {
  const { t } = useFormTranslations();
  const { draft, change } = useDeviceForm();
  const index = draft.connections.findIndex(({ kind }) => kind === 'http');
  const connection = draft.connections[index] as DraftHttpConnection | undefined;
  const path = `connections.${index}`;
  const set = (patch: Partial<DraftHttpConnection>) =>
    connection && change((all) => ({ ...all, connections: replaced(all.connections, { ...connection, ...patch }) }));

  return (
    <FormSection
      icon={<CableIcon className="size-4" />}
      title={t('connections.titleHttp')}
      intro={t('connections.introHttp')}
    >
      {connection ? (
        <>
          <TextInput
            path={`${path}.baseUrl`}
            label={t('connections.baseUrl')}
            description={t('connections.baseUrlHint')}
            value={connection.baseUrl}
            onChange={(baseUrl) => set({ baseUrl })}
          />
          <LoginFields path={`${path}.login`} login={connection.login} onChange={(login) => set({ login })} />
          <MoreSettings paths={[`${path}.headers`]}>
            <HeadersEditor
              path={`${path}.headers`}
              headers={connection.headers}
              onChange={(headers) => set({ headers })}
            />
          </MoreSettings>
          {/* A result only counts for what was tested. */}
          <ConnectionTrial key={JSON.stringify(connection)} connectionId={connection.id} />
        </>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          onPress={() =>
            change((all) => ({ ...all, connections: [...all.connections, newConnection('http', all.connections)] }))
          }
          data-cy="device-add-connection"
        >
          <PlusIcon className="size-4" />
          {t('connections.addHttp')}
        </Button>
      )}
    </FormSection>
  );
}
