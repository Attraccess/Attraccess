import type { CustomDeviceTemplate } from '@attraccess/application-models';
import { PageHeader } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { DeviceForm } from '../form/DeviceForm';
import type { DeviceDraft } from '../form/model/draft';
import { EMPTY_DRAFT } from '../form/model/newItems';
import { DEVICES_PATH } from '../shared/devicePaths';
import { StartChoices } from './StartChoices';
import { TemplateForm } from './TemplateForm';
import { useStartTranslations } from './useStartTranslations';

/** Asks how to start, then shows the form of the new device. */
export function NewDevicePage() {
  const { t } = useStartTranslations();
  const [template, setTemplate] = useState<CustomDeviceTemplate | null>(null);
  const [draft, setDraft] = useState<DeviceDraft | null>(null);

  if (draft) return <DeviceForm initialDraft={draft} backTo={DEVICES_PATH} />;
  return (
    <div>
      <PageHeader title={t('new.title')} subtitle={template ? undefined : t('new.subtitle')} backTo={DEVICES_PATH} />
      {template ? (
        <TemplateForm template={template} onBack={() => setTemplate(null)} onFilled={setDraft} />
      ) : (
        <StartChoices onEmpty={() => setDraft(EMPTY_DRAFT)} onTemplate={setTemplate} />
      )}
    </div>
  );
}
