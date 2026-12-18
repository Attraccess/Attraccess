import { Button } from '@attraccess/plugins-frontend-ui';
import { PlusIcon, ZapIcon } from 'lucide-react';
import type { DraftEvent } from '../model/mqttDraft';
import { newEvent } from '../model/mqttItems';
import { useFormTranslations } from '../useFormTranslations';
import { EventCard } from './EventCard';
import { FormSection } from './FormSection';

interface EventsSectionProps {
  events: readonly DraftEvent[];
  onChange: (change: (events: DraftEvent[]) => DraftEvent[]) => void;
}

/** Messages of an MQTT device that each are something happening, such as a button press. */
export function EventsSection({ events, onChange }: Readonly<EventsSectionProps>) {
  const { t } = useFormTranslations();
  return (
    <FormSection icon={<ZapIcon className="size-4" />} title={t('events.title')} intro={t('events.intro')}>
      {events.map((event, index) => (
        <EventCard key={event.uid} index={index} event={event} siblings={events} onChange={onChange} />
      ))}
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        onPress={() => onChange((all) => [...all, newEvent(all)])}
        data-cy="device-add-event"
      >
        <PlusIcon className="size-4" />
        {t('events.add')}
      </Button>
    </FormSection>
  );
}
