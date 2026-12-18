import { MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';
import type { DiscoveredDeviceDto } from '@attraccess/react-query-client';
import { Button, Card, Disclosure } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { devicePath } from '../shared/devicePaths';
import { useSharedTranslations } from '../shared/useSharedTranslations';
import { useStartTranslations } from './useStartTranslations';

interface FoundDeviceCardProps {
  device: DiscoveredDeviceDto;
  /** Without it the device cannot be added. */
  onAdd: () => void;
}

const lengthOf = (list: unknown): number => (Array.isArray(list) ? list.length : 0);

/** The device's own ID, which tells two of the same kind apart: the discovery ID without its server. */
const ownIdOf = ({ discoveryId, serverId }: DiscoveredDeviceDto): string =>
  discoveryId.startsWith(`${serverId}:`) ? discoveryId.slice(`${serverId}:`.length) : discoveryId;

/** A device that was found, with where, what it is, what of it can be used and what cannot. */
export function FoundDeviceCard({ device, onAdd }: Readonly<FoundDeviceCardProps>) {
  const { t, language } = useStartTranslations();
  const { t: tShared } = useSharedTranslations();
  const { name, model, definition, unsupported, notes, alreadyAdded, serverName } = device;
  const ownId = ownIdOf(device);
  return (
    <Card className="gap-2 p-4" data-cy="device-found">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 text-sm wrap-anywhere">
          <h3 className="font-medium">{name}</h3>
          {ownId !== name && (
            <p className="text-xs text-muted" data-cy="device-found-id">
              {t('find.id', { id: ownId })}
            </p>
          )}
          <p className="text-muted" data-cy="device-found-server">
            {t('find.onServer', { name: serverName })}
          </p>
          {(model || definition) && (
            <p className="text-muted" data-cy="device-found-type">
              {[model, definition && tShared(`types.${definition.type}`)].filter(Boolean).join(' · ')}
            </p>
          )}
          <p>
            {definition
              ? t('find.offers', {
                  states: lengthOf(definition.states),
                  events: lengthOf(definition.events),
                  actions: lengthOf(definition.actions),
                })
              : t('find.notSupported')}
          </p>
          {alreadyAdded.length > 0 && (
            <p data-cy="device-found-already-added">
              {t('find.alreadyAdded')}{' '}
              {alreadyAdded.map(({ id, name: addedName }, index) => (
                <span key={id}>
                  {index > 0 && ', '}
                  <Link to={devicePath({ provider: MQTT_DEVICE_PROVIDER, id })} className="text-accent hover:underline">
                    {addedName}
                  </Link>
                </span>
              ))}
            </p>
          )}
          {notes.map((note) => (
            <p key={note.en} className="text-muted">
              {note[language]}
            </p>
          ))}
        </div>
        {definition && (
          <Button
            size="sm"
            variant="secondary"
            aria-label={t('find.addNamed', { name })}
            onPress={onAdd}
            data-cy="device-found-add"
          >
            <PlusIcon className="size-4" />
            {t('find.add')}
          </Button>
        )}
      </div>
      {unsupported.length > 0 && (
        <Disclosure>
          <Disclosure.Heading>
            <Button slot="trigger" size="sm" variant="ghost">
              {t('find.unsupported', { count: unsupported.length })}
              <Disclosure.Indicator />
            </Button>
          </Disclosure.Heading>
          <Disclosure.Content>
            <ul className="list-disc pl-5 text-sm text-muted wrap-anywhere">
              {unsupported.map((entity, index) => (
                <li key={`${index}-${entity.name}`}>
                  {t('find.unsupportedItem', { ...entity, reason: entity.reason[language] })}
                </li>
              ))}
            </ul>
          </Disclosure.Content>
        </Disclosure>
      )}
    </Card>
  );
}
