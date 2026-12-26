import { createContext } from 'react';

/**
 * True while the resource page's QR link starts the resource: the start, takeover and stop controls wait for it, so
 * the same start cannot run twice.
 */
export const LinkStartContext = createContext(false);
