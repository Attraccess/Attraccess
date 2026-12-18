import type { DraftState } from '../model/draft';
import type { SuggestionSource } from './suggestions';

// What the fields of a state suggest from. A state asked for over HTTP hears no messages, so its fields stay plain.

/** The paths into the messages on the state's topic. */
export const statePathSource = ({ source }: DraftState): SuggestionSource | undefined =>
  source.kind === 'mqtt' ? { connectionId: source.connectionId, kind: 'paths', topic: source.topic } : undefined;

/** The values at the state's path of the messages on its topic. */
export const stateValueSource = ({ source, path }: DraftState): SuggestionSource | undefined =>
  source.kind === 'mqtt' ? { connectionId: source.connectionId, kind: 'values', topic: source.topic, path } : undefined;
