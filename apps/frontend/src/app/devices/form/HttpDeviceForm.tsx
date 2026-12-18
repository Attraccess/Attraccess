import { HTTP_DEVICE_PROVIDER } from '@attraccess/application-models';
import { DeviceForm, type KindFormProps } from './DeviceForm';
import { httpDefinitionOf } from './model/httpDefinitionOf';
import type { HttpDeviceDraft } from './model/httpDraft';
import { HttpDeviceSections } from './sections/HttpDeviceSections';
import { useHttpDeviceApi } from './useHttpDeviceApi';

/** Creates or changes an HTTP device: its addresses, what is read from it and what it can be told to do. */
export function HttpDeviceForm(props: Readonly<KindFormProps<HttpDeviceDraft>>) {
  const api = useHttpDeviceApi();
  return (
    <DeviceForm
      {...props}
      provider={HTTP_DEVICE_PROVIDER}
      api={api}
      definitionOf={httpDefinitionOf}
      Sections={HttpDeviceSections}
    />
  );
}
