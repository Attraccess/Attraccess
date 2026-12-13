import { Button } from '@attraccess/plugins-frontend-ui';
import { PlusIcon, ZapIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { newEvent } from '../model/newItems';
import { useFormTranslations } from '../useFormTranslations';
import { EventCard } from './EventCard';
import { FormSection } from './FormSection';

export function EventsSection() {
  const { t } = useFormTranslations();
  const { draft, change } = useDeviceForm();
  const mqtt = draft.connections.find(({ kind }) => kind === 'mqtt');
  return (
    <FormSection icon={<ZapIcon className="size-4" />} title={t('events.title')} intro={t('events.intro')}>
      {draft.events.map((event, index) => (
        <EventCard key={event.uid} index={index} event={event} />
      ))}
      {mqtt ? (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          onPress={() => change((all) => ({ ...all, events: [...all.events, newEvent(all, mqtt.id)] }))}
          data-cy="device-add-event"
        >
          <PlusIcon className="size-4" />
          {t('events.add')}
        </Button>
      ) : (
        <p className="text-sm">{t('events.needsMqtt')}</p>
      )}
    </FormSection>
  );
}
