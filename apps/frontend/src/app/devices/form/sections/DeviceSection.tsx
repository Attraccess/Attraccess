import { CUSTOM_DEVICE_TYPES } from '@attraccess/application-models';
import { BoxIcon } from 'lucide-react';
import { useSharedTranslations } from '../../shared/useSharedTranslations';
import { useDeviceForm } from '../DeviceFormContext';
import { SelectInput } from '../fields/SelectInput';
import { TextInput } from '../fields/TextInput';
import { useFormTranslations } from '../useFormTranslations';
import { FormSection } from './FormSection';

export function DeviceSection() {
  const { t } = useFormTranslations();
  const { t: tShared } = useSharedTranslations();
  const { draft, change, deviceId } = useDeviceForm();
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
          onChange={(name) => change((all) => ({ ...all, name }))}
        />
        <SelectInput
          path="type"
          label={t('device.type')}
          description={t('device.typeHint')}
          value={draft.type}
          items={CUSTOM_DEVICE_TYPES.map((key) => ({ key, label: tShared(`types.${key}`) }))}
          onChange={(type) => change((all) => ({ ...all, type }))}
        />
        <TextInput
          path="model"
          label={t('device.model')}
          value={draft.model}
          onChange={(model) => change((all) => ({ ...all, model }))}
        />
      </div>
    </FormSection>
  );
}
