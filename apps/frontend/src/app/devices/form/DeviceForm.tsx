import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import { Button } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { DeviceFormProvider } from './DeviceFormProvider';
import { IssueSummary } from './IssueSummary';
import type { DeviceIssue } from './issues';
import type { DeviceDraft } from './model/draft';
import { isEmptyDraft } from './model/newItems';
import { HttpDeviceSections } from './sections/HttpDeviceSections';
import { MqttDeviceSections } from './sections/MqttDeviceSections';
import { UnsavedChangesGuard } from './UnsavedChangesGuard';
import { useFormTranslations } from './useFormTranslations';
import { useSaveDevice } from './useSaveDevice';

interface DeviceFormProps {
  /** HTTP or MQTT: the form has the fields of this kind only. */
  kind: CustomDeviceProviderKey;
  initialDraft: DeviceDraft;
  /** Undefined for a new device. */
  deviceId?: string;
  /** The device was saved; its ID. */
  onSaved: (id: string) => void;
  /** Without it there is no Cancel button. */
  onCancel?: () => void;
}

/** Creates or changes an HTTP or MQTT device: how it is reached, what it reports and what it can do. */
export function DeviceForm({ kind, initialDraft, deviceId, onSaved, onCancel }: Readonly<DeviceFormProps>) {
  const { t } = useFormTranslations();
  const [initial] = useState(initialDraft);
  const [draft, setDraft] = useState(initial);
  const [issues, setIssues] = useState<readonly DeviceIssue[]>([]);
  const { save, isSaving, isSaved } = useSaveDevice(kind, deviceId, setIssues, onSaved);

  // A new device that a template filled in is not saved anywhere either.
  const isPrefilled = deviceId === undefined && !isEmptyDraft(initial);

  return (
    <div data-cy="device-form">
      <DeviceFormProvider
        kind={kind}
        deviceId={deviceId}
        draft={draft}
        onChange={setDraft}
        issues={issues}
        onIssuesChange={setIssues}
      >
        <div className="flex flex-col gap-8">
          {kind === 'http' ? <HttpDeviceSections /> : <MqttDeviceSections />}
          <div className="flex flex-col gap-4">
            <IssueSummary kind={kind} issues={issues} draft={draft} />
            <div className="flex flex-wrap justify-end gap-2">
              {onCancel && (
                <Button variant="secondary" onPress={onCancel}>
                  {t('cancel')}
                </Button>
              )}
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
