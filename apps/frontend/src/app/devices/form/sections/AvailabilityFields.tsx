import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { useDeviceForm } from '../DeviceFormContext';
import { ConnectionSelect } from '../fields/ConnectionSelect';
import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import type { DraftAvailability } from '../model/draft';
import { usePathSuggestions } from '../samples/usePathSuggestions';
import { useTopicSuggestions } from '../samples/useTopicSuggestions';
import { useValueSuggestions } from '../samples/useValueSuggestions';
import { useFormTranslations } from '../useFormTranslations';

/** Many MQTT devices publish on a topic of their own whether they are online. */
export function AvailabilityFields() {
  const { t } = useFormTranslations();
  const { draft, change, clearIssues } = useDeviceForm();
  const { availability, connections } = draft;
  const mqtt = connections.find(({ kind }) => kind === 'mqtt');
  const connectionId = availability?.connectionId ?? null;
  const topic = availability?.topic ?? '';
  const topics = useTopicSuggestions(connectionId);
  const paths = usePathSuggestions(connectionId, topic);
  const values = useValueSuggestions(connectionId, topic, availability?.path ?? '');
  const set = (patch: Partial<DraftAvailability>) =>
    change((all) => ({ ...all, availability: all.availability && { ...all.availability, ...patch } }));
  const toggle = (isOn: boolean) => {
    clearIssues();
    change((all) => ({
      ...all,
      availability:
        isOn && mqtt ? { connectionId: mqtt.id, topic: '', path: '', online: 'online', offline: 'offline' } : null,
    }));
  };
  if (!mqtt && !availability) return null;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <LabeledSwitch isSelected={availability !== null} onChange={toggle} data-cy="device-availability">
          {t('device.availability')}
        </LabeledSwitch>
        <p className="mt-1 text-xs text-muted">{t('device.availabilityHint')}</p>
      </div>
      {availability && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <ConnectionSelect
            path="availability.connectionId"
            isMqttOnly
            value={availability.connectionId}
            onChange={(connection) => connection && set({ connectionId: connection.id })}
          />
          <SuggestingTextInput
            path="availability.topic"
            label={t('device.availabilityTopic')}
            suggestions={topics}
            value={availability.topic}
            onChange={(topic) => set({ topic })}
          />
          <SuggestingTextInput
            path="availability.online"
            label={t('device.online')}
            suggestions={values}
            value={availability.online}
            onChange={(online) => set({ online })}
          />
          <SuggestingTextInput
            path="availability.offline"
            label={t('device.offline')}
            suggestions={values}
            value={availability.offline}
            onChange={(offline) => set({ offline })}
          />
          <SuggestingTextInput
            path="availability.path"
            label={t('states.valuePath')}
            suggestions={paths}
            description={t('states.valuePathHint')}
            value={availability.path}
            onChange={(path) => set({ path })}
          />
        </div>
      )}
    </div>
  );
}
