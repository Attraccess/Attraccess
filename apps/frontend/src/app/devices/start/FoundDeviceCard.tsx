import { CUSTOM_DEVICE_PROVIDER } from '@attraccess/application-models';
import type { DiscoveredDeviceDto } from '@attraccess/react-query-client';
import { Button, Card, Checkbox, Disclosure } from '@heroui/react';
import { Link } from 'react-router-dom';
import { devicePath } from '../shared/devicePaths';
import { useStartTranslations } from './useStartTranslations';

interface FoundDeviceCardProps {
  device: DiscoveredDeviceDto;
  isSelected: boolean;
  onSelect: (isSelected: boolean) => void;
}

const lengthOf = (list: unknown): number => (Array.isArray(list) ? list.length : 0);

/** A device that was found, with what of it can be used and what cannot. */
export function FoundDeviceCard({ device, isSelected, onSelect }: Readonly<FoundDeviceCardProps>) {
  const { t, language } = useStartTranslations();
  const { name, model, definition, unsupported, notes, alreadyAdded } = device;
  return (
    <Card className="gap-2 p-4" data-cy="device-found">
      <div className="flex items-start gap-3">
        {definition && (
          <Checkbox
            aria-label={t('find.select', { name })}
            isSelected={isSelected}
            onChange={onSelect}
            className="mt-1"
          >
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
            </Checkbox.Content>
          </Checkbox>
        )}
        <div className="min-w-0 flex-1 text-sm wrap-anywhere">
          <h3 className="font-medium">{name}</h3>
          {model && <p className="text-muted">{model}</p>}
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
                  <Link
                    to={devicePath({ provider: CUSTOM_DEVICE_PROVIDER, id })}
                    className="text-accent hover:underline"
                  >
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
