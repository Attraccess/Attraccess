import { Button, PageHeader } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DeviceFormProvider } from './DeviceFormProvider';
import { IssueSummary } from './IssueSummary';
import type { DeviceIssue } from './issues';
import type { DeviceDraft } from './model/draft';
import { EMPTY_DRAFT } from './model/newItems';
import { ActionsSection } from './sections/ActionsSection';
import { ConnectionsSection } from './sections/ConnectionsSection';
import { DeviceSection } from './sections/DeviceSection';
import { EventsSection } from './sections/EventsSection';
import { StatesSection } from './sections/StatesSection';
import { UnsavedChangesGuard } from './UnsavedChangesGuard';
import { useFormTranslations } from './useFormTranslations';
import { useSaveDevice } from './useSaveDevice';

interface DeviceFormProps {
  initialDraft: DeviceDraft;
  /** Undefined for a new device. */
  deviceId?: string;
  backTo: string;
}

/** Creates or changes a self-defined device: how it is reached, what it reports and what it can do. */
export function DeviceForm({ initialDraft, deviceId, backTo }: Readonly<DeviceFormProps>) {
  const { t } = useFormTranslations();
  const navigate = useNavigate();
  const [initial] = useState(initialDraft);
  const [draft, setDraft] = useState(initial);
  const [issues, setIssues] = useState<readonly DeviceIssue[]>([]);
  const { save, isSaving, isSaved } = useSaveDevice(deviceId, setIssues);

  // A new device that a template filled in is not saved anywhere either.
  const isPrefilled = deviceId === undefined && initial !== EMPTY_DRAFT;

  return (
    <div data-cy="device-form">
      <PageHeader
        title={deviceId === undefined ? t('createTitle') : t('editTitle', { name: initial.name })}
        backTo={backTo}
      />
      <DeviceFormProvider
        deviceId={deviceId}
        draft={draft}
        onChange={setDraft}
        issues={issues}
        onIssuesChange={setIssues}
      >
        <div className="flex flex-col gap-8">
          <DeviceSection />
          <ConnectionsSection />
          <StatesSection />
          <EventsSection />
          <ActionsSection />
          <div className="flex flex-col gap-4">
            <IssueSummary issues={issues} draft={draft} />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onPress={() => navigate(backTo)}>
                {t('cancel')}
              </Button>
              <Button variant="primary" isPending={isSaving} onPress={() => void save(draft)} data-cy="device-save">
                {t(deviceId === undefined ? 'create' : 'save')}
              </Button>
            </div>
          </div>
        </div>
      </DeviceFormProvider>
      <UnsavedChangesGuard isDirty={(isPrefilled || draft !== initial) && !isSaved} />
    </div>
  );
}
