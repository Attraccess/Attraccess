import { createContext } from 'react';

/** True inside a card that already frames the session (the resource page's action card). */
export const FramedSessionContext = createContext(false);
