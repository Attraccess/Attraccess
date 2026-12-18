import { Button } from '@attraccess/plugins-frontend-ui';
import { CableIcon, PlusIcon } from 'lucide-react';
import { useConnectionNames } from '../fields/useConnectionNames';
import type { DraftHttpConnection, HttpDeviceDraft } from '../model/httpDraft';
import { isConnectionUsed, newHttpConnection } from '../model/httpItems';
import { replaced, without } from '../model/replaced';
import { useFormTranslations } from '../useFormTranslations';
import { FormSection } from './FormSection';
import { HttpConnectionFields } from './HttpConnectionFields';
import { ItemCard } from './ItemCard';
import { RemoveConnection } from './RemoveConnection';

interface HttpConnectionSectionProps {
  draft: HttpDeviceDraft;
  onChange: (change: (connections: DraftHttpConnection[]) => DraftHttpConnection[]) => void;
}

/**
 * Where an HTTP device is reached. Most devices have one address, shown as it is; a device with several shows one
 * card per address, and states and actions choose theirs. An address nothing goes to can be removed.
 */
export function HttpConnectionSection({ draft, onChange }: Readonly<HttpConnectionSectionProps>) {
  const { t } = useFormTranslations();
  const nameOf = useConnectionNames();
  const { connections } = draft;
  const set = (connection: DraftHttpConnection, patch: Partial<DraftHttpConnection>) =>
    onChange((all) => replaced(all, { ...connection, ...patch }));
  const removerOf = (connection: DraftHttpConnection) =>
    !isConnectionUsed(draft, connection.id) && (
      <RemoveConnection name={nameOf(connection)} onRemove={() => onChange((all) => without(all, connection.uid))} />
    );
  const [only] = connections;

  return (
    <FormSection
      icon={<CableIcon className="size-4" />}
      title={t('connections.titleHttp')}
      intro={t('connections.introHttp')}
    >
      {connections.length === 1 && (
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <HttpConnectionFields path="connections.0" connection={only} onChange={(patch) => set(only, patch)} />
          </div>
          {removerOf(only)}
        </div>
      )}
      {connections.length > 1 &&
        connections.map((connection, index) => (
          <ItemCard
            key={connection.uid}
            path={`connections.${index}`}
            title={nameOf(connection)}
            startsOpen={connection.baseUrl === ''}
            aside={removerOf(connection)}
          >
            <HttpConnectionFields
              path={`connections.${index}`}
              connection={connection}
              onChange={(patch) => set(connection, patch)}
            />
          </ItemCard>
        ))}
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        onPress={() => onChange((all) => [...all, newHttpConnection(all)])}
        data-cy="device-add-connection"
      >
        <PlusIcon className="size-4" />
        {t(connections.length === 0 ? 'connections.addHttp' : 'connections.addAnotherHttp')}
      </Button>
    </FormSection>
  );
}
