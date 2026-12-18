import { Button } from '@attraccess/plugins-frontend-ui';
import { CableIcon, PlusIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { useConnectionNames } from '../fields/useConnectionNames';
import type { DraftConnection, DraftHttpConnection } from '../model/draft';
import { newConnection } from '../model/newItems';
import { replaced } from '../model/replaced';
import { useFormTranslations } from '../useFormTranslations';
import { HttpConnectionFields } from './HttpConnectionFields';
import { FormSection } from './FormSection';
import { ItemCard } from './ItemCard';
import { RemoveConnection } from './RemoveConnection';

const isHttp = (connection: DraftConnection): connection is DraftHttpConnection => connection.kind === 'http';

/**
 * Where an HTTP device is reached. Most devices have one address, shown as it is; a device with several shows one
 * card per address, and states and actions choose theirs.
 */
export function HttpConnectionSection() {
  const { t } = useFormTranslations();
  const { draft, change } = useDeviceForm();
  const nameOf = useConnectionNames();
  const connections = draft.connections.filter(isHttp);
  const set = (connection: DraftHttpConnection, patch: Partial<DraftHttpConnection>) =>
    change((all) => ({ ...all, connections: replaced(all.connections, { ...connection, ...patch }) }));
  const add = () =>
    change((all) => ({ ...all, connections: [...all.connections, newConnection('http', all.connections)] }));
  const pathOf = (connection: DraftHttpConnection) => `connections.${draft.connections.indexOf(connection)}`;

  return (
    <FormSection
      icon={<CableIcon className="size-4" />}
      title={t('connections.titleHttp')}
      intro={t('connections.introHttp')}
    >
      {connections.length === 1 && (
        <HttpConnectionFields
          path={pathOf(connections[0])}
          connection={connections[0]}
          onChange={(patch) => set(connections[0], patch)}
        />
      )}
      {connections.length > 1 &&
        connections.map((connection) => (
          <ItemCard
            key={connection.uid}
            path={pathOf(connection)}
            title={nameOf(connection)}
            startsOpen={connection.baseUrl === ''}
            aside={<RemoveConnection connection={connection} name={nameOf(connection)} />}
          >
            <HttpConnectionFields
              path={pathOf(connection)}
              connection={connection}
              onChange={(patch) => set(connection, patch)}
            />
          </ItemCard>
        ))}
      <Button size="sm" variant="secondary" className="self-start" onPress={add} data-cy="device-add-connection">
        <PlusIcon className="size-4" />
        {t(connections.length === 0 ? 'connections.addHttp' : 'connections.addAnotherHttp')}
      </Button>
    </FormSection>
  );
}
