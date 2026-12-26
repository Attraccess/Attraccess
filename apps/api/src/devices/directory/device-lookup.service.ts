// Asks the providers for their devices on behalf of a page: one that hangs or fails says so and holds up nobody.
import type { DeviceAttention, DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import { within } from '../model/deadline';
import type { DeviceRef } from '../model/node-config';
import { RecentLists } from '../model/recent-lists';
import { replacementOf } from '../model/replaced';
import { DeviceProviderRegistry, DeviceProviderUnavailableError } from '../provider-registry.service';
import type { DeviceProviderDto } from './device-directory.dto';
import type { MissingReason } from './node-use';

/** How long a page waits for one provider. */
export const PROVIDER_LIMIT_MS = 10_000;

const TEXTS = {
  missing: {
    en: 'The plugin of these devices is missing, disabled or not licensed.',
    de: 'Das Plugin dieser Geräte fehlt, ist deaktiviert oder nicht lizenziert.',
  },
  not_answering: {
    en: 'The devices cannot be read at the moment.',
    de: 'Die Geräte können im Moment nicht gelesen werden.',
  },
  not_ready: {
    en: 'The connection to the devices is not ready.',
    de: 'Die Verbindung zu den Geräten ist nicht bereit.',
  },
} as const;

/** `description`: null when there is none; `missing` then says why. */
export type FoundDevice =
  { description: DeviceDescription; missing: null } | { description: null; missing: MissingReason };
export type ProviderDevices = { provider: DeviceProviderDto; devices: readonly DeviceDescription[] | null };

@Injectable()
export class DeviceLookupService {
  private readonly recent: RecentLists<ProviderDevices>;

  constructor(private readonly registry: DeviceProviderRegistry) {
    this.recent = new RecentLists(registry, (key) => this.list(key));
  }

  nameOf(provider: string): string {
    return this.registry.get(provider)?.provider.name ?? provider;
  }

  registered(): string[] {
    return this.registry.all().map(({ key }) => key);
  }

  /** Every device of one provider; null when it is missing or does not answer. */
  async list(key: string): Promise<ProviderDevices> {
    const devices = await this.ask(() => this.registry.list(key));
    const entry = this.registry.get(key);
    const status = !entry ? 'missing' : 'value' in devices ? (entry.ready ? 'ready' : 'not_ready') : 'not_answering';
    return {
      provider: {
        key,
        name: this.nameOf(key),
        ready: status === 'ready',
        status,
        reason: status === 'ready' ? null : (entry?.notReady ?? TEXTS[status]),
      },
      devices: 'value' in devices ? devices.value : null,
    };
  }

  /**
   * As {@link list}, but the same answer for some seconds, unless the provider reports a change: for a page that has to
   * look through the devices of everybody.
   */
  listRecent(key: string): Promise<ProviderDevices> {
    return this.recent.get(key);
  }

  forgetRecent(): void {
    this.recent.forget();
  }

  async find({ provider, deviceId }: DeviceRef): Promise<FoundDevice> {
    const answer = await this.ask(() => this.registry.describe(provider, deviceId));
    if (!('value' in answer)) return { description: null, missing: answer.missing };
    return answer.value
      ? { description: answer.value, missing: null }
      : { description: null, missing: 'device_missing' };
  }

  /**
   * A warning for a device that is replaced but still named by flows; empty when its replacement is gone. The device's
   * own page shows the flows and why right there, so it gets no link to itself.
   */
  async replacedAttention(
    { provider, deviceId }: DeviceRef,
    description: DeviceDescription | null,
    onItsPage = false,
  ): Promise<DeviceAttention[]> {
    const by = description && replacementOf(description);
    if (!by || !(await this.find(by)).description) return [];
    const en = 'Another device stands for this one, but flows still use it.';
    const de = 'Ein anderes Gerät ersetzt dieses, aber Flows nutzen es noch.';
    const attention = { key: 'replaced', severity: 'warning' as const };
    if (onItsPage) return [{ ...attention, text: { en, de } }];
    return [
      {
        ...attention,
        text: {
          en: `${en} Open the device to see why, and try again.`,
          de: `${de} Öffnen Sie das Gerät, um den Grund zu sehen, und versuchen Sie es erneut.`,
        },
        link: `/devices/${encodeURIComponent(provider)}/${encodeURIComponent(deviceId)}`,
      },
    ];
  }

  private async ask<T>(work: () => Promise<T>): Promise<{ value: T } | { missing: MissingReason }> {
    try {
      const answer = await within(
        PROVIDER_LIMIT_MS,
        work().then((value) => ({ value })),
      );
      return answer ?? { missing: 'provider_unavailable' };
    } catch (error) {
      if (error instanceof DeviceProviderUnavailableError) return { missing: error.reason };
      throw error;
    }
  }
}
