import type { DeviceDraft } from './draft';

/** Whether anything of the device goes over a connection, so it cannot simply be removed. */
export const isConnectionUsed = ({ states, events, actions, availability }: DeviceDraft, connectionId: string) =>
  states.some(({ source }) => source.connectionId === connectionId) ||
  events.some((event) => event.connectionId === connectionId) ||
  actions.some(({ request }) => request.connectionId === connectionId) ||
  availability?.connectionId === connectionId;
