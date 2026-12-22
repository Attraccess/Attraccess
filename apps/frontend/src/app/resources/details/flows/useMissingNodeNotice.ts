import { createContext, useCallback, useContext, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../components/toastProvider';
import de from './de.json';
import en from './en.json';

/** The notice of a flow page, shared by its views through MissingNodeNoticeProvider. */
export const MissingNodeNoticeContext = createContext<((nodeId: string) => void) | null>(null);

/**
 * Tells that the node a link led to is not in the flow, once per link. Below a MissingNodeNoticeProvider (the resource
 * flow page) the simple view and the canvas it falls back to share one notice; elsewhere each caller has its own.
 */
export function useMissingNodeNotice(): (nodeId: string) => void {
  const shared = useContext(MissingNodeNoticeContext);
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();
  const { key } = useLocation();
  const told = useRef<string | null>(null);
  const own = useCallback(
    (nodeId: string) => {
      const link = `${key}:${nodeId}`;
      if (told.current === link) return;
      told.current = link;
      toast.info({ title: t('nodeMissing') });
    },
    [key, toast, t],
  );
  return shared ?? own;
}
