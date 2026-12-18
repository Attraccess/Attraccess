import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import { useState } from 'react';
import { DeviceForm } from '../form/DeviceForm';
import type { DeviceDraft } from '../form/model/draft';
import { emptyDraftOf } from '../form/model/newItems';
import { ServerStep } from './ServerStep';
import type { DeviceTemplate } from './deviceTemplatesOf';
import { TemplateChoices } from './TemplateChoices';
import { TemplateForm } from './TemplateForm';

interface NewDeviceFlowProps {
  kind: CustomDeviceProviderKey;
  /** The ID of the MQTT server when it is the only one: nobody is asked then. */
  soleServerId?: string;
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
  /** Without it the choice of how to start has no way back. */
  onBack?: () => void;
}

/** Offers the templates of the kind and the empty start, asks what a template needs, and shows the new device's form. */
export function NewDeviceFlow({ kind, soleServerId, onAdded, onCancel, onBack }: Readonly<NewDeviceFlowProps>) {
  const [template, setTemplate] = useState<DeviceTemplate | null>(null);
  const [isAskingServer, setIsAskingServer] = useState(false);
  const [draft, setDraft] = useState<DeviceDraft | null>(null);

  if (draft) return <DeviceForm kind={kind} initialDraft={draft} onSaved={onAdded} onCancel={onCancel} />;
  if (template) {
    return (
      <TemplateForm
        kind={kind}
        template={template}
        serverId={soleServerId}
        onBack={() => setTemplate(null)}
        onFilled={setDraft}
      />
    );
  }
  if (isAskingServer) {
    return (
      <ServerStep
        onBack={() => setIsAskingServer(false)}
        onChosen={(serverId) => setDraft(emptyDraftOf(kind, Number(serverId)))}
      />
    );
  }
  const startEmpty = () => {
    if (kind === 'mqtt' && soleServerId === undefined) return setIsAskingServer(true);
    setDraft(emptyDraftOf(kind, soleServerId === undefined ? null : Number(soleServerId)));
  };
  return <TemplateChoices kind={kind} onEmpty={startEmpty} onTemplate={setTemplate} onBack={onBack} />;
}
