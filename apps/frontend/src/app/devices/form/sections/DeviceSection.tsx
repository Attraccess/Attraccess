import { CUSTOM_DEVICE_TYPES } from '@attraccess/application-models';
import { BoxIcon } from 'lucide-react';
import { useSharedTranslations } from '../../shared/useSharedTranslations';
import { useDeviceForm } from '../DeviceFormContext';
import { SelectInput } from '../fields/SelectInput';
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
  const { t: tShared } = useSharedTranslations();
  const { deviceId } = useDeviceForm();
  return (
    <FormSection icon={<BoxIcon className="size-4" />} title={t('device.title')}>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <TextInput
          path="name"
          label={t('device.name')}
          value={draft.name}
          isRequired
          // The button that led to the empty form is gone, and the focus with it.
          autoFocus={deviceId === undefined}
          onChange={(name) => onChange({ name })}
        />
        <SelectInput
          path="type"
          label={t('device.type')}
          description={t('device.typeHint')}
          value={draft.type}
          items={CUSTOM_DEVICE_TYPES.map((key) => ({ key, label: tShared(`types.${key}`) }))}
          onChange={(type) => onChange({ type })}
        />
        <TextInput
          path="model"
          label={t('device.model')}
          value={draft.model}
          onChange={(model) => onChange({ model })}
        />
      </div>
    </FormSection>
  );
}
