import { createContext, useCallback, useContext, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../components/toastProvider';
import de from './de.json';
import en from './en.json';

const Notice = createContext<((nodeId: string) => void) | null>(null);

/** Tells that the node a link led to is not in the flow: once per link, whichever view finds out. */
function useCreateNotice(): (nodeId: string) => void {
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const { key } = useLocation();
  const told = useRef<string | null>(null);
  return useCallback(
    (nodeId: string) => {
      const link = `${key}:${nodeId}`;
      if (told.current === link) return;
      told.current = link;
      toast.info({ title: t('nodeMissing') });
    },
    [key, toast, t],
  );
}

/** Shared by the views of a flow page, so the simple view and the canvas it falls back to do not both tell. */
export function MissingNodeNoticeProvider({ children }: Readonly<{ children: ReactNode }>) {
  return <Notice.Provider value={useCreateNotice()}>{children}</Notice.Provider>;
}

export function useMissingNodeNotice(): (nodeId: string) => void {
  const own = useCreateNotice();
  return useContext(Notice) ?? own;
}
