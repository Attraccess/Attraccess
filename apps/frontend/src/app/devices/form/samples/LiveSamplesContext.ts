import { createContext, use } from 'react';
import type { LiveSamplesStore } from './LiveSamplesStore';

/** off: nobody listens, as without the permission to see MQTT messages. */
export type ListeningStatus = 'off' | 'listening' | 'paused' | 'unavailable';

interface LiveSamplesValue {
  /** The server of the MQTT device, whose messages the fields suggest from; null until one is chosen. */
  serverId: number | null;
  store: LiveSamplesStore;
  statusOf: (serverId: number) => ListeningStatus;
  setPaused: (serverId: number, isPaused: boolean) => void;
  /** Subscribes again after the subscription failed. */
  retry: (serverId: number) => void;
}

/** What the form of an MQTT device hears on its server, for the fields that suggest from it. */
export const LiveSamplesContext = createContext<LiveSamplesValue | null>(null);

/** For SuggestingTextInput, useSamplesSelector and ListeningLine; null outside a device form, which suggests nothing. */
export function useLiveSamples(): LiveSamplesValue | null {
  return use(LiveSamplesContext);
}
