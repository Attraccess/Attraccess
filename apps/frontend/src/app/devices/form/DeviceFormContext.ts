import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import { createContext, use } from 'react';
import type { DeviceKindApi } from './deviceKindApi';
import type { DeviceIssue } from './issues';

interface DeviceFormValue {
  /** The provider of the device, which flows name it by. */
  provider: CustomDeviceProviderKey;
  /** The routes of the kind, for the tests of the form. */
  api: DeviceKindApi;
  /** The saved device; undefined while a new one is made. */
  deviceId: string | undefined;
  /** The name as it stands, for what a test logs. */
  deviceName: string;
  /** The definition as it stands, for the tests of the form. */
  definition: () => Record<string, unknown>;
  /** What is wrong at this place of the definition, in the language of the page. */
  issueAt: (path: string) => string | undefined;
  hasIssueIn: (path: string) => boolean;
  /** For a field that was changed since. */
  clearIssue: (path: string) => void;
  /** For lists whose items moved, so a message does not end up at another one. */
  clearIssues: () => void;
  /** What the API found while something was tried out. */
  showIssues: (issues: readonly DeviceIssue[]) => void;
}

/**
 * What the fields of both kinds of device share: where the API reports what is wrong, and how a part is tried out. The
 * draft itself stays with the sections of its kind (HttpDeviceSections, MqttDeviceSections).
 */
export const DeviceFormContext = createContext<DeviceFormValue | null>(null);

export function useDeviceForm(): DeviceFormValue {
  const form = use(DeviceFormContext);
  if (!form) throw new Error('useDeviceForm needs a DeviceFormProvider');
  return form;
}
