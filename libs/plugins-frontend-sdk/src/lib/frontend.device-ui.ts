import type { ReactNode } from 'react';
import type { AttraccessFrontendPluginAuthData } from './frontend.pluggable';

// The pages for devices belong to Attraccess: one list, one "Add device" picker, one device page for every provider.
// A plugin that offers devices (backend `PluginDevicesContext`) plugs its own pieces into them through
// `getDeviceUi()`. The host renders each piece inside an error boundary. Titles are in the user's language.

/** The device as the host's device page knows it. */
export interface PluginDeviceDetails {
  /** The provider key, as in `PluginDeviceUi.provider`. */
  provider: string;
  /** Unique in the provider. */
  id: string;
  name: string;
  /** `plug`, `light`, `lock`, ... (the backend's `DeviceType`). */
  type: string;
  model: string | null;
  /** The provider lets the page offer Delete / a name field. */
  removable: boolean;
  renamable: boolean;
  health: { state: string; reason: string | null; since: string | null };
}

/** One entry of the "Add device" picker. It opens the host's add page (`/devices/new/:provider/:key`). */
export interface DeviceAddOption {
  /** Stable and unique in the provider; part of the URL of the add page. */
  key: string;
  title: string;
  /** One sentence under the title. */
  description: string;
  icon: ReactNode;
  /** More words the picker's search finds. */
  keywords?: string[];
  /** Hide the option for users who may not use it, e.g. by a permission of the plugin. */
  isVisible?(auth: AttraccessFrontendPluginAuthData | null): boolean;
  /**
   * The steps of adding the device, shown inside the host's add page. Call `onAdded` with the ID of the new device
   * and the host opens its page; `onCancel` takes the user back.
   */
  render(context: { onAdded(deviceId: string): void; onCancel(): void }): ReactNode;
}

/** A card on the Settings tab of the device page. It has its own form and its own Save. */
export interface DeviceSection {
  key: string;
  title: string;
  /**
   * `card` (default): the host wraps the section in a titled card. `bare`: the section is several cards of its own
   * (`title` then only names it for the host's error messages).
   */
  layout?: 'card' | 'bare';
  isVisible?(device: PluginDeviceDetails): boolean;
  render(context: { deviceId: string; device: PluginDeviceDetails; onSaved(): void }): ReactNode;
}

/** An extra tab of the device page, labelled with the provider, e.g. "Firmware · Shelly". */
export interface DeviceTab {
  key: string;
  title: string;
  isVisible?(device: PluginDeviceDetails): boolean;
  render(context: { deviceId: string; device: PluginDeviceDetails }): ReactNode;
}

export interface PluginDeviceUi {
  /** The key of the backend `DeviceProvider`: `matter`, `shelly`, `wago`, `cesentry`, `custom`. */
  provider: string;
  /** The provider's name in the picker and on tabs; the key by default. */
  providerName?: string;
  addOptions?: DeviceAddOption[];
  sections?: DeviceSection[];
  tabs?: DeviceTab[];
}
