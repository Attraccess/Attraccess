import { COMPANION_IPAD_PLATFORM } from '@attraccess/application-models';
import type { CompanionDevice } from '@attraccess/react-query-client';

/** Whether a Companion is an iPad: the server neither offers its app nor knows of newer versions. */
export const isIpad = ({ platform }: Pick<CompanionDevice, 'platform'>): boolean =>
  platform === COMPANION_IPAD_PLATFORM;
