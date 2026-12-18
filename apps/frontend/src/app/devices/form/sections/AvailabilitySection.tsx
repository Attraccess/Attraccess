import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { RadioTowerIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import type { DraftAvailability } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import { FormSection } from './FormSection';

/** Many MQTT devices publish on a topic of their own whether they are online. */
export function AvailabilitySection() {
  const { t } = useFormTranslations();
  const { draft, change, clearIssues } = useDeviceForm();
  const { availability, connections } = draft;
  const mqtt = connections.find(({ kind }) => kind === 'mqtt');
  const valuesOn = { connectionId: availability?.connectionId ?? null, topic: availability?.topic ?? '' };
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
    <FormSection icon={<RadioTowerIcon className="size-4" />} title={t('availability.title')}>
      <div>
        <LabeledSwitch isSelected={availability !== null} onChange={toggle} data-cy="device-availability">
          {t('availability.switch')}
        </LabeledSwitch>
        <p className="mt-1 text-xs text-muted">{t('availability.hint')}</p>
      </div>
      {availability && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <SuggestingTextInput
            path="availability.topic"
            label={t('availability.topic')}
            source={{ connectionId: availability.connectionId, kind: 'topics' }}
            value={availability.topic}
            onChange={(topic) => set({ topic })}
          />
          <SuggestingTextInput
            path="availability.online"
            label={t('availability.online')}
            source={{ ...valuesOn, kind: 'values', path: availability.path }}
            value={availability.online}
            onChange={(online) => set({ online })}
          />
          <SuggestingTextInput
            path="availability.offline"
            label={t('availability.offline')}
            source={{ ...valuesOn, kind: 'values', path: availability.path }}
            value={availability.offline}
            onChange={(offline) => set({ offline })}
          />
          <SuggestingTextInput
            path="availability.path"
            label={t('states.valuePath')}
            source={{ ...valuesOn, kind: 'paths' }}
            description={t('states.valuePathHint')}
            value={availability.path}
            onChange={(path) => set({ path })}
          />
        </div>
      )}
    </FormSection>
  );
}
