import { useEffect } from 'react';
import { wallEventsUrl } from '../api';

/** Several changes in a burst (a session ends, another starts) cost one refetch. */
const CHANGE_DEBOUNCE_MS = 500;
/** Wait before a stream the browser gave up on is opened again; doubles with every further failure. */
export const RECONNECT_MIN_MS = 5_000;
export const RECONNECT_MAX_MS = 60_000;

/** Calls `onChange` (keep it stable) when the server reports a change of the wall, and after every reconnect. */
export function useWallEvents(token: string, enabled: boolean, onChange: () => void) {
  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    let source: EventSource;
    let changeTimer: ReturnType<typeof setTimeout> | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let reconnectDelay = RECONNECT_MIN_MS;
    // Changes while no stream was open were missed: the next open makes up for them.
    let interrupted = false;

    const changed = () => {
      clearTimeout(changeTimer);
      changeTimer = setTimeout(onChange, CHANGE_DEBOUNCE_MS);
    };
    const connect = () => {
      const current = new EventSource(wallEventsUrl(token));
      source = current;
      current.addEventListener('changed', changed);
      current.addEventListener('open', () => {
        reconnectDelay = RECONNECT_MIN_MS;
        if (interrupted) changed();
        interrupted = false;
      });
      current.addEventListener('error', () => {
        interrupted = true;
        // The browser reconnects on its own after a network error, but gives up for good on any answer but 200, such
        // as a proxy's 502 while the server restarts.
        if (current.readyState !== EventSource.CLOSED) return;
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connect, reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
      });
    };
    connect();
    return () => {
      clearTimeout(changeTimer);
      clearTimeout(reconnectTimer);
      source.close();
    };
  }, [token, enabled, onChange]);
}
