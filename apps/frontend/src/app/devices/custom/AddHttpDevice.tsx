import { HTTP_DEVICE_TEMPLATES, type HttpDeviceDefinition } from '@attraccess/application-models';
import { HttpDeviceForm } from '../form/HttpDeviceForm';
import { httpDraftOf } from '../form/model/httpDraftOf';
import { emptyHttpDraft } from '../form/model/httpItems';
import { NewDeviceFlow } from '../start/NewDeviceFlow';

interface AddHttpDeviceProps {
  /** The device was saved; its ID. */
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
}

const fromTemplate = (definition: HttpDeviceDefinition) => httpDraftOf({ name: '', definition, isSaved: false });

/** The add page of HTTP devices: the template to start from, or an empty form. There is nothing to search for. */
export function AddHttpDevice({ onAdded, onCancel }: Readonly<AddHttpDeviceProps>) {
  return (
    <NewDeviceFlow
      templates={HTTP_DEVICE_TEMPLATES}
      draftOf={fromTemplate}
      emptyDraft={emptyHttpDraft}
      Form={HttpDeviceForm}
      onAdded={onAdded}
      onCancel={onCancel}
    />
  );
}
