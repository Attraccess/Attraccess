import { createContext } from 'react';

/** Lets a page inside the signed-out layout say that it brings its own full-page layout (UnauthorizedLayout). */
export const OwnPageLayoutContext = createContext<((hasOwnLayout: boolean) => void) | null>(null);
