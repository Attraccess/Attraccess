// `device`: what one device says while its page is open: values, health, what needs attention and events, as the
// provider reports them.
// Subscribing keeps the device observed, so a provider that fetches values does it for open pages only; leaving
// releases it again, on whichever instance holds the connection.
import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { LiveSubscription, liveSubscriptionKey } from '@attraccess/shared';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { Observable } from 'rxjs';
import { LiveTopicProvider } from '../../live-updates/live-topic-provider';
import { LiveTopicsService } from '../../live-updates/live-topics.service';
import { DeviceWatchService, type DeviceUpdate } from '../device-watch.service';
import { UNKNOWN_HEALTH, type DeviceModel } from '../model/device-model';

export const DEVICE_LIVE_PERMISSION = 'resources.update';
/** Changes that follow each other within this time are told once. */
export const DEVICE_LIVE_BATCH_MS = 100;

type DeviceSubscription = Extract<LiveSubscription, { topic: 'device' }>;

/**
 * Every value and the health as the model knows them now. Unlike the API's answers (`shownHealth`, which falls back to
 * a description the provider was just asked for), the description here is an old snapshot: the health the provider
 * reported since is newer, and it is unknown once the provider is gone, so that is what is sent.
 */
export function deviceLiveState(model: DeviceModel) {
  return {
    // A device can be renamed where it comes from while its page is open.
    name: model.description?.name,
    health: model.gone || !model.known ? UNKNOWN_HEALTH : model.health,
    interrupted: model.interruption,
    readings: (model.description?.parts ?? []).flatMap(({ key: part, states }) =>
      states.flatMap(({ key: state }) => {
        const reading = model.reading(part, state);
        return reading ? [{ part, state, reading }] : [];
      }),
    ),
  };
}

@Injectable()
export class DeviceLiveTopicsProvider implements LiveTopicProvider, OnModuleInit {
  readonly topics = [{ topic: 'device', scope: 'device' }] as const;

  constructor(
    private readonly registry: LiveTopicsService,
    private readonly devices: DeviceWatchService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  authorize(subscriptions: readonly LiveSubscription[], user: AuthenticatedUser) {
    const rejected = new Map<string, string>();
    if (user.effectivePermissions?.has(DEVICE_LIVE_PERMISSION) === true) return rejected;
    for (const subscription of subscriptions) rejected.set(liveSubscriptionKey(subscription), 'Forbidden');
    return rejected;
  }

  source(subscription: LiveSubscription): Observable<{ data: object }> {
    const { provider, deviceId } = subscription as DeviceSubscription;
    return new Observable((subscriber) => {
      let timer: NodeJS.Timeout | null = null;
      // Only a description that just came is newer than the one the page loaded.
      let isDescribed = false;
      const tell = () => {
        timer = null;
        const model = this.devices.model(provider, deviceId);
        // Nothing to tell before the provider said anything: an unknown health would only flicker on the page.
        if (!model?.known) return;
        const attention = isDescribed && model.description ? { attention: model.description.attention ?? [] } : {};
        isDescribed = false;
        subscriber.next({ data: { eventType: 'values', ...deviceLiveState(model), ...attention } });
      };
      const soon = () => {
        timer ??= setTimeout(tell, DEVICE_LIVE_BATCH_MS);
      };
      // Held for as long as the page listens, whatever else watches the device.
      const release = this.devices.watch(provider, deviceId, 'all', { health: true });
      const stop = this.devices.onUpdate((model, update: DeviceUpdate) => {
        if (model.provider !== provider || model.deviceId !== deviceId) return;
        if (update.kind === 'event') {
          const { part, event, data, observedAt, missed } = update.event;
          subscriber.next({ data: { eventType: 'event', part, event, data, observedAt, missed: missed ?? false } });
          return;
        }
        if (update.kind === 'device' || update.kind === 'snapshot') isDescribed = true;
        soon();
      });
      soon();
      return () => {
        stop();
        release();
        if (timer) clearTimeout(timer);
      };
    });
  }
}
