import type { DeviceDraft } from './draft';

/** What of the device goes over a connection, by name; `availability` is a topic without one. */
export function connectionUsers({ states, events, actions, availability }: DeviceDraft, connectionId: string) {
  return {
    names: [
      ...states.filter(({ source }) => source.connectionId === connectionId),
      ...events.filter((event) => event.connectionId === connectionId),
      ...actions.filter(({ request }) => request.connectionId === connectionId),
    ].map(({ name, key }) => name || key),
    availability: availability?.connectionId === connectionId,
  };
}
