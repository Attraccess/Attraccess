import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import { Button } from '@attraccess/plugins-frontend-ui';
import { useState, type ComponentType } from 'react';
import type { DeviceKindApi } from './deviceKindApi';
import { DeviceFormProvider } from './DeviceFormProvider';
import { IssueSummary } from './IssueSummary';
import type { DeviceIssue } from './issues';
import type { Json } from './model/definitionItems';
import type { DraftChange, DraftDevice } from './model/draft';
import { isEmptyDraft } from './model/newItems';
import { UnsavedChangesGuard } from './UnsavedChangesGuard';
import { useFormTranslations } from './useFormTranslations';
import { useSaveDevice } from './useSaveDevice';

/** The sections of one kind of device, which get its draft. */
export interface DraftSectionsProps<Draft> {
  draft: Draft;
  change: DraftChange<Draft>;
}

/** What HttpDeviceForm and MqttDeviceForm take. */
export interface KindFormProps<Draft> {
  initialDraft: Draft;
  /** Undefined for a new device. */
  deviceId?: string;
  /** The device was saved; its ID. */
  onSaved: (id: string) => void;
  /** Without it there is no Cancel button. */
  onCancel?: () => void;
}

interface DeviceFormProps<Draft> extends KindFormProps<Draft> {
  provider: CustomDeviceProviderKey;
  api: DeviceKindApi;
  definitionOf: (draft: Draft) => Json;
  Sections: ComponentType<DraftSectionsProps<Draft>>;
}

/** Creates or changes a device of one kind: the sections of its kind, what is wrong, and the buttons. */
export function DeviceForm<Draft extends DraftDevice<unknown, unknown>>(props: Readonly<DeviceFormProps<Draft>>) {
  const { provider, api, definitionOf, Sections, initialDraft, deviceId, onSaved, onCancel } = props;
  const { t } = useFormTranslations();
  const [initial] = useState(initialDraft);
  const [draft, setDraft] = useState(initial);
  const [issues, setIssues] = useState<readonly DeviceIssue[]>([]);
  const { save, isSaved } = useSaveDevice(api, deviceId, setIssues, onSaved);

  // A new device that a template filled in is not saved anywhere either.
  const isPrefilled = deviceId === undefined && !isEmptyDraft(initial);

  return (
    <div data-cy="device-form">
      <DeviceFormProvider
        provider={provider}
        api={api}
        deviceId={deviceId}
        deviceName={draft.name}
        definition={() => definitionOf(draft)}
        issues={issues}
        onIssuesChange={setIssues}
      >
        <div className="flex flex-col gap-8">
          <Sections draft={draft} change={setDraft} />
          <div className="flex flex-col gap-4">
            <IssueSummary issues={issues} items={draft} />
            <div className="flex flex-wrap justify-end gap-2">
              {onCancel && (
                <Button variant="secondary" onPress={onCancel}>
                  {t('cancel')}
                </Button>
              )}
              <Button
                variant="primary"
                isPending={api.isSaving}
                onPress={() => void save({ name: draft.name.trim(), definition: definitionOf(draft) })}
                data-cy="device-save"
              >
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
