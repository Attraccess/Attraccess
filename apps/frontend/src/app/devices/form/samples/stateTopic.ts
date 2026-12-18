import type { DraftState } from '../model/draft';

/** The topic a state is read from; none for one that is asked for over HTTP. */
export const stateTopic = ({ source }: DraftState): string => (source.kind === 'mqtt' ? source.topic : '');
