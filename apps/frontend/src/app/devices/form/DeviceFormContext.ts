import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import { createContext, use } from 'react';
import type { DeviceIssue } from './issues';
import type { DeviceDraft } from './model/draft';

interface DeviceFormValue {
  /** HTTP or MQTT: what the device is made of, and which fields the form has. */
  kind: CustomDeviceProviderKey;
  draft: DeviceDraft;
  change: (change: (draft: DeviceDraft) => DeviceDraft) => void;
  /** The saved device; undefined while a new one is made. */
  deviceId: string | undefined;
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

/** The draft of the form and what is wrong with it, for its fields. */
export const DeviceFormContext = createContext<DeviceFormValue | null>(null);

export function useDeviceForm(): DeviceFormValue {
  const form = use(DeviceFormContext);
  if (!form) throw new Error('useDeviceForm needs a DeviceFormProvider');
  return form;
}
