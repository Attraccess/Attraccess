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
  /** The provider lets the page offer Delete / a name field. */
  removable: boolean;
  renamable: boolean;
  /** `DeviceDescription.features` of the provider. Missing on hosts older than this. */
  features?: readonly string[];
  health: { state: string; reason: string | null; since: string | null };
}

/**
 * One kind of device a plugin offers, which is one entry of the "Add device" picker. It opens the host's add page
 * (`/devices/new/:provider`). The kind decides how a device is added: it shows found devices first and the other
 * ways (by address, by code, from a template) after them.
 */
export interface DeviceKindUi {
  /** The key of the backend `DeviceProvider` that owns the devices of this kind; part of the URL of the add page. */
  provider: string;
  /** In the user's language, e.g. "Shelly" or "HTTP device". */
  name: string;
  /** One sentence under the name. */
  description: string;
  icon: ReactNode;
  /** More words the picker's search finds. */
  keywords?: string[];
  /** Hide the kind for users who may not use it, e.g. by a permission of the plugin. */
  isVisible?(auth: AttraccessFrontendPluginAuthData | null): boolean;
  /**
   * The page that adds a device, shown inside the host's add page. Call `onAdded` with the ID of the new device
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
  /** The key of the backend `DeviceProvider` that `sections` and `tabs` belong to: `matter`, `shelly`, `wago`, `cesentry`, `http`, `mqtt`, `companion`. */
  provider: string;
  /** The provider's name on tabs and in the device list; the key by default. */
  providerName?: string;
  /** What is offered in the "Add device" picker: one entry per kind, usually exactly one. */
  kinds: DeviceKindUi[];
  /**
   * One sentence for the Delete confirmation of the provider's devices: what else deleting does, e.g. that the device
   * also leaves its network. In the user's language. Hosts older than this ignore it.
   */
  deleteNotice?: string;
  sections?: DeviceSection[];
  tabs?: DeviceTab[];
}
