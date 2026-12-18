import { LabeledSwitch } from '@attraccess/plugins-frontend-ui';
import { RadioTowerIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { SuggestingTextInput } from '../fields/SuggestingTextInput';
import type { DraftAvailability } from '../model/mqttDraft';
import { useFormTranslations } from '../useFormTranslations';
import { FormSection } from './FormSection';

const SWITCHED_ON: DraftAvailability = { topic: '', path: '', online: 'online', offline: 'offline' };

interface AvailabilitySectionProps {
  availability: DraftAvailability | null;
  onChange: (change: (availability: DraftAvailability | null) => DraftAvailability | null) => void;
}

/** Many MQTT devices publish on a topic of their own whether they are online. */
export function AvailabilitySection({ availability, onChange }: Readonly<AvailabilitySectionProps>) {
  const { t } = useFormTranslations();
  const { clearIssues } = useDeviceForm();
  const set = (patch: Partial<DraftAvailability>) => onChange((current) => current && { ...current, ...patch });
  const toggle = (isOn: boolean) => {
    clearIssues();
    onChange(() => (isOn ? SWITCHED_ON : null));
  };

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
            source={{ kind: 'topics' }}
            value={availability.topic}
            onChange={(topic) => set({ topic })}
          />
          <SuggestingTextInput
            path="availability.online"
            label={t('availability.online')}
            source={{ kind: 'values', topic: availability.topic, path: availability.path }}
            value={availability.online}
            onChange={(online) => set({ online })}
          />
          <SuggestingTextInput
            path="availability.offline"
            label={t('availability.offline')}
            source={{ kind: 'values', topic: availability.topic, path: availability.path }}
            value={availability.offline}
            onChange={(offline) => set({ offline })}
          />
          <SuggestingTextInput
            path="availability.path"
            label={t('states.valuePath')}
            source={{ kind: 'paths', topic: availability.topic }}
            description={t('states.valuePathHint')}
            value={availability.path}
            onChange={(path) => set({ path })}
          />
        </div>
      )}
    </FormSection>
  );
}
