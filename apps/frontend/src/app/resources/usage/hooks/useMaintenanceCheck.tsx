import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useCanManageMaintenance,
  useGetOneResourceById,
  useListMaintenanceRequestsKey,
  type CreateMaintenanceRequestDto,
} from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useModuleLicense } from '../../../../components/licenseRefusal/useModuleLicense';
import { useAuth } from '../../../../hooks/useAuth';
import { useToastMessage } from '../../../../components/toastProvider';
import { MaintenanceCheckDialog } from '../components/MaintenanceCheckDialog';
import en from '../components/MaintenanceCheckDialog/en.json';
import de from '../components/MaintenanceCheckDialog/de.json';

/** What the end call sends: nothing, or the maintenance request to file once the session ended. */
export interface MaintenanceCheckAnswer {
  maintenanceRequest?: CreateMaintenanceRequestDto;
}

/** How long ending a session waits for the data that decides whether to ask "Is the machine OK?". */
export const MAINTENANCE_CHECK_WAIT_MS = 3000;

/** Settles a waiting check: `true` once decided or timed out, `false` when the page went away. */
type Waiter = (stillMounted: boolean) => void;

/**
 * The "Is the machine OK?" check of the end flows in ActiveSessionDisplay and ParallelSessionsDisplay.
 *
 * Whether to ask depends on the license, the user's maintenance permission and the resource's setting. While any of
 * them is still loading, ending a session waits for them up to {@link MAINTENANCE_CHECK_WAIT_MS}; still unknown after
 * that (or failed to load), the session ends without asking. Ending never hangs: leaving the page ends the wait too.
 */
export function useMaintenanceCheck(resourceId: number) {
  const { t } = useTranslations({ en, de });
  const { user } = useAuth();
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const maintenanceLicense = useModuleLicense('maintenance');
  const permissionsQuery = useCanManageMaintenance({ path: { resourceId } });
  const resourceQuery = useGetOneResourceById({ path: { id: resourceId } });
  const permissions = permissionsQuery.data;
  const resource = resourceQuery.data;
  const [pending, setPending] = useState<{ answer: (value: MaintenanceCheckAnswer | null) => void } | null>(null);
  // An end is waiting for the data: its button shows as busy, so it cannot be pressed a second time meanwhile.
  const [isWaiting, setIsWaiting] = useState(false);

  // The same people who see "Report a problem", on resources that ask.
  const isAsked =
    maintenanceLicense.status === 'licensed' &&
    permissions?.canManage === false &&
    !!resource?.askMaintenanceCheckOnSessionEnd;
  // A failed query has settled too (then nothing is asked); an unknown license is the API's to decide.
  const isDecided = maintenanceLicense.status !== 'loading' && !permissionsQuery.isPending && !resourceQuery.isPending;

  const latest = useRef({ isAsked, isDecided });
  const waiters = useRef(new Set<Waiter>());
  useEffect(() => {
    latest.current = { isAsked, isDecided };
    if (isDecided) [...waiters.current].forEach((settle) => settle(true));
  }, [isAsked, isDecided]);
  useEffect(() => {
    const current = waiters.current;
    return () => [...current].forEach((settle) => settle(false));
  }, []);

  const ask = useCallback(() => new Promise<MaintenanceCheckAnswer | null>((answer) => setPending({ answer })), []);

  /** Resolves with what to send along with the end call, or null when the user cancelled the end. */
  const requestMaintenanceCheck = useCallback(
    (sessionUserId: number | null | undefined): Promise<MaintenanceCheckAnswer | null> => {
      if (!user || sessionUserId !== user.id) return Promise.resolve({});
      if (isDecided) return isAsked ? ask() : Promise.resolve({});
      return new Promise((resolve) => {
        const settle: Waiter = (stillMounted) => {
          clearTimeout(timer);
          waiters.current.delete(settle);
          if (stillMounted) setIsWaiting(waiters.current.size > 0);
          if (stillMounted && latest.current.isAsked) void ask().then(resolve);
          else resolve({});
        };
        const timer = setTimeout(() => settle(true), MAINTENANCE_CHECK_WAIT_MS);
        waiters.current.add(settle);
        setIsWaiting(true);
      });
    },
    [ask, isAsked, isDecided, user],
  );

  const answer = useCallback(
    (value: MaintenanceCheckAnswer | null) => {
      pending?.answer(value);
      setPending(null);
    },
    [pending],
  );

  /** Tells the user what became of the request; the end response only says so when one was sent. */
  const showMaintenanceRequestResult = useCallback(
    (filed: boolean | undefined) => {
      if (filed === undefined) return;
      if (!filed) {
        toast.warning({ title: t('notFiled.title'), description: t('notFiled.description'), duration: 10_000 });
        return;
      }
      queryClient.invalidateQueries({ queryKey: [useListMaintenanceRequestsKey] });
      toast.success({ title: t('filed.title'), description: t('filed.description') });
    },
    [queryClient, t, toast],
  );

  const modal = (
    <MaintenanceCheckDialog
      isOpen={pending !== null}
      onMachineOk={() => answer({})}
      onNeedsMaintenance={(reason) => answer({ maintenanceRequest: { reason } })}
      onCancel={() => answer(null)}
    />
  );

  return { requestMaintenanceCheck, isWaitingForMaintenanceCheck: isWaiting, showMaintenanceRequestResult, modal };
}
