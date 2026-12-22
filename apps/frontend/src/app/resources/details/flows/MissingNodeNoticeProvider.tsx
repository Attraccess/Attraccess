import type { ReactNode } from 'react';
import { MissingNodeNoticeContext, useMissingNodeNotice } from './useMissingNodeNotice';

/** Shared by the views of a flow page, so the simple view and the canvas it falls back to do not both tell. */
export function MissingNodeNoticeProvider({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <MissingNodeNoticeContext.Provider value={useMissingNodeNotice()}>{children}</MissingNodeNoticeContext.Provider>
  );
}
