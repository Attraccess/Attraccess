import { useState, type ComponentType } from 'react';
import type { KindFormProps } from '../form/DeviceForm';
import type { DeviceTemplate } from './deviceTemplate';
import { ServerStep } from './ServerStep';
import { TemplateChoices } from './TemplateChoices';
import { TemplateForm } from './TemplateForm';

interface NewDeviceFlowProps<Definition, Draft> {
  /** The templates of the kind, and the form they fill. */
  templates: readonly DeviceTemplate<Definition>[];
  draftOf: (definition: Definition) => Draft;
  /** The form of a device of the kind that nothing was entered for, on the server when one was chosen. */
  emptyDraft: (serverId: number | null) => Draft;
  /** An empty device needs a server that is asked for first (MQTT devices with several servers). */
  asksServer?: boolean;
  /** The ID of the MQTT server when it is the only one: templates do not ask for it then. */
  soleServerId?: string;
  Form: ComponentType<KindFormProps<Draft>>;
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
  /** Without it the choice of how to start has no way back. */
  onBack?: () => void;
}

/** Offers the templates of the kind and the empty start, asks what a template needs, and shows the new device's form. */
export function NewDeviceFlow<Definition, Draft>(props: Readonly<NewDeviceFlowProps<Definition, Draft>>) {
  const { templates, draftOf, emptyDraft, asksServer = false, soleServerId, Form, onAdded, onCancel, onBack } = props;
  const [template, setTemplate] = useState<DeviceTemplate<Definition> | null>(null);
  const [isAskingServer, setIsAskingServer] = useState(false);
  const [draft, setDraft] = useState<{ value: Draft } | null>(null);

  if (draft) return <Form initialDraft={draft.value} onSaved={onAdded} onCancel={onCancel} />;
  if (template) {
    return (
      <TemplateForm
        template={template}
        serverId={soleServerId}
        draftOf={draftOf}
        onBack={() => setTemplate(null)}
        onFilled={(value) => setDraft({ value })}
      />
    );
  }
  if (isAskingServer) {
    return (
      <ServerStep
        onBack={() => setIsAskingServer(false)}
        onChosen={(serverId) => setDraft({ value: emptyDraft(Number(serverId)) })}
      />
    );
  }
  const startEmpty = () => {
    if (asksServer) setIsAskingServer(true);
    else setDraft({ value: emptyDraft(soleServerId === undefined ? null : Number(soleServerId)) });
  };
  return (
    <TemplateChoices
      templates={templates}
      onEmpty={startEmpty}
      onTemplate={setTemplate}
      onCancel={onCancel}
      onBack={onBack}
    />
  );
}
