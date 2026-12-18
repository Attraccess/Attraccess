import { createContext, use } from 'react';
import type { DraftHttpConnection } from '../model/httpDraft';

const NONE: readonly DraftHttpConnection[] = [];

/** The addresses of the HTTP device in the form, for the requests that choose one. Set by HttpDeviceSections. */
export const HttpConnectionsContext = createContext<readonly DraftHttpConnection[]>(NONE);

export const useHttpConnections = (): readonly DraftHttpConnection[] => use(HttpConnectionsContext);
