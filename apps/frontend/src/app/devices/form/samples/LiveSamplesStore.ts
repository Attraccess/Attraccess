import type { MqttExplorerLiveMessage } from '../../../../utils/live-updates/types';
import { NO_SAMPLES, withMessages, type ServerSamples } from './serverSamples';

/**
 * The samples of every server, outside React state: a batch arrives every 250 ms, and only the fields of that server
 * render again, not the whole form.
 */
export class LiveSamplesStore {
  private readonly servers = new Map<number, ServerSamples>();
  private readonly listeners = new Set<() => void>();

  of(serverId: number | null): ServerSamples {
    return (serverId !== null && this.servers.get(serverId)) || NO_SAMPLES;
  }

  add(serverId: number, messages: readonly MqttExplorerLiveMessage[]): void {
    const before = this.of(serverId);
    const after = withMessages(before, messages);
    if (after === before) return;
    this.servers.set(serverId, after);
    for (const listener of this.listeners) listener();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}
