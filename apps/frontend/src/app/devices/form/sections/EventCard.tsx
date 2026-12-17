import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { useDeviceForm } from '../DeviceFormContext';
import { ConnectionSelect } from '../fields/ConnectionSelect';
import { KeyInput } from '../fields/KeyInput';
import { MoreSettings } from '../fields/MoreSettings';
import { QosSelect } from '../fields/QosSelect';
import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import { TextInput } from '../fields/TextInput';
import type { DraftEvent } from '../model/draft';
import { renamed } from '../model/renamed';
import { replaced, without } from '../model/replaced';
import { useTopicSuggestions } from '../samples/useTopicSuggestions';
import { EventTrial } from '../trials/EventTrial';
import { useFormTranslations } from '../useFormTranslations';
import { EventMatchFields } from './EventMatchFields';
import { ItemCard } from './ItemCard';
import { RemoveItem } from './RemoveItem';

export function EventCard({ index, event }: Readonly<{ index: number; event: DraftEvent }>) {
  const { t } = useFormTranslations();
  const { draft, change, clearIssues } = useDeviceForm();
  const path = `events.${index}`;
  const topics = useTopicSuggestions(event.connectionId);
  const title = event.name || t('unnamed');
  const set = (patch: Partial<DraftEvent>) =>
    change((all) => ({ ...all, events: replaced(all.events, { ...event, ...patch }) }));

  return (
    <ItemCard
      path={path}
      title={title}
      startsOpen={event.name === ''}
      aside={
        <RemoveItem
          label={t('events.remove', { name: title })}
          title={t('events.removeTitle', { name: title })}
          isSaved={event.isSaved}
          uses={{ event: event.key }}
          onRemove={() => {
            clearIssues();
            change((all) => ({ ...all, events: without(all.events, event.uid) }));
          }}
        />
      }
    >
      <TextInput
        path={`${path}.name`}
        label={t('events.name')}
        description={t('events.nameHint')}
        value={event.name}
        onChange={(name) => set(renamed(event, name, draft.events, 'event'))}
      />
      <ConnectionSelect
        path={`${path}.connectionId`}
        isMqttOnly
        value={event.connectionId}
        onChange={(connection) => connection && set({ connectionId: connection.id })}
      />
      <SuggestingTextInput
        path={`${path}.topic`}
        label={t('events.topic')}
        suggestions={topics}
        description={t('events.topicHint')}
        value={event.topic}
        onChange={(topic) => set({ topic })}
      />
      <EventMatchFields
        path={`${path}.match`}
        connectionId={event.connectionId}
        topic={event.topic}
        match={event.match}
        onChange={(match) => set({ match })}
      />
      <MoreSettings paths={[`${path}.qos`, `${path}.key`]}>
        <div>
          <LabeledSwitch isSelected={event.includeRetained} onChange={(includeRetained) => set({ includeRetained })}>
            {t('events.includeRetained')}
          </LabeledSwitch>
          <p className="mt-1 text-xs text-muted">{t('events.includeRetainedHint')}</p>
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <QosSelect path={`${path}.qos`} value={event.qos} onChange={(qos) => set({ qos })} />
          <KeyInput path={`${path}.key`} item={event} onChange={set} />
        </div>
      </MoreSettings>
      {/* A result only counts for what was tested. */}
      <EventTrial key={JSON.stringify(event)} eventKey={event.key} />
    </ItemCard>
  );
}
