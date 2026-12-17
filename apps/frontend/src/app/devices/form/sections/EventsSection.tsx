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
  const connection = draft.connections.find(({ kind }) => kind === 'mqtt');
  return (
    <FormSection icon={<ZapIcon className="size-4" />} title={t('events.title')} intro={t('events.intro')}>
      {draft.events.map((event, index) => (
        <EventCard key={event.uid} index={index} event={event} />
      ))}
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        onPress={() => change((all) => ({ ...all, events: [...all.events, newEvent(all, connection?.id ?? '')] }))}
        data-cy="device-add-event"
      >
        <PlusIcon className="size-4" />
        {t('events.add')}
      </Button>
    </FormSection>
  );
}
