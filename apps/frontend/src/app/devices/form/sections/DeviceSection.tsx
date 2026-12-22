import { BoxIcon } from 'lucide-react';
import { useDeviceForm } from '../DeviceFormContext';
import { TextInput } from '../fields/TextInput';
import { useFormTranslations } from '../useFormTranslations';
import type { DraftGeneral } from '../model/draft';
import { FormSection } from './FormSection';

interface DeviceSectionProps {
  draft: DraftGeneral;
  onChange: (patch: Partial<DraftGeneral>) => void;
}

/** The General card: what both kinds of device have. */
export function DeviceSection({ draft, onChange }: Readonly<DeviceSectionProps>) {
  const { t } = useFormTranslations();
  const { deviceId } = useDeviceForm();
  return (
    <FormSection icon={<BoxIcon className="size-4" />} title={t('device.title')}>
      <TextInput
        path="name"
        label={t('device.name')}
        value={draft.name}
        isRequired
        // The button that led to the empty form is gone, and the focus with it.
        autoFocus={deviceId === undefined}
        onChange={(name) => onChange({ name })}
      />
    </FormSection>
  );
}
