import type { ReactNode } from 'react';
import { NotFound } from '../../app/not-found';
import { useCanManageSettings } from './useCanManageSettings';

/**
 * Wraps the explanation of a switched-off module: for those who may not switch it on, its page does not exist, and they
 * see the normal "Not found" page instead.
 */
export function SwitchedOffModule({ children }: Readonly<{ children: ReactNode }>) {
  return useCanManageSettings() ? children : <NotFound />;
}
