import type { CustomDeviceTemplate } from '@attraccess/application-models';
import { useState } from 'react';
import { DeviceForm } from '../form/DeviceForm';
import type { DeviceDraft } from '../form/model/draft';
import { EMPTY_DRAFT } from '../form/model/newItems';
import { StartChoices } from './StartChoices';
import { TemplateForm } from './TemplateForm';
import { useStartTranslations } from './useStartTranslations';

interface NewDeviceProps {
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
}

/** Asks how to start, then shows the form of the new self-defined device. */
export function NewDevice({ onAdded, onCancel }: Readonly<NewDeviceProps>) {
  const { t } = useStartTranslations();
  const [template, setTemplate] = useState<CustomDeviceTemplate | null>(null);
  const [draft, setDraft] = useState<DeviceDraft | null>(null);

  if (draft) return <DeviceForm initialDraft={draft} onSaved={onAdded} onCancel={onCancel} />;
  return (
    <div>
      {!template && <p className="mb-4 text-sm text-muted">{t('new.subtitle')}</p>}
      {template ? (
        <TemplateForm template={template} onBack={() => setTemplate(null)} onFilled={setDraft} />
      ) : (
        <StartChoices onEmpty={() => setDraft(EMPTY_DRAFT)} onTemplate={setTemplate} />
      )}
    </div>
  );
}
