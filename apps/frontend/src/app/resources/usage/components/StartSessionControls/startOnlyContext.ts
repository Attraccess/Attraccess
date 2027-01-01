import { createContext } from 'react';

/** True where a session is only started as part of something else, which says itself that there is none yet. */
export const StartOnlyContext = createContext(false);
