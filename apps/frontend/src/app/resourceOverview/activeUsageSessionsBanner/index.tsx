import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertTitle,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Spinner,
} from '@heroui/react';
import { Check, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import { NetworkRestrictedAction } from '@attraccess/application-models';
import { useGetAllResources, useGetAllResourcesKey } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import { MY_SESSIONS_QUERY } from './mySessionsQuery';
import { useNetworkRestriction } from '../../../hooks/useNetworkRestriction';
import { NetworkRestrictedHint } from '../../../components/networkRestriction/NetworkRestrictedHint';
import { useEndOwnSession, useEndSessionErrorMessage } from './useEndOwnSession';
import en from './translations/en.json';
import de from './translations/de.json';

export type ActiveUsageSessionsBannerProps = {
  onShowMySessions: () => void;
};

export function ActiveUsageSessionsBanner({ onShowMySessions }: ActiveUsageSessionsBannerProps) {
  const { t } = useTranslations({ en, de });
  const queryClient = useQueryClient();
  const toast = useToastMessage();

  // Fetch just the total count (1 item per page is sufficient)
  const { data, isLoading, isFetching, refetch } = useGetAllResources({
    query: { onlyInUseByMe: true, page: 1, limit: 1 },
  });

  const activeCount = useMemo(() => data?.total ?? 0, [data?.total]);

  const [isEndingAll, setIsEndingAll] = useState(false);
  // Read by callbacks of sessions that end while the others still do.
  const isEndingAllRef = useRef(false);
  const { isRestricted } = useNetworkRestriction();
  const endRestricted = isRestricted(NetworkRestrictedAction.UsageEnd);
  const endSessionErrorMessage = useEndSessionErrorMessage();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [endStatuses, setEndStatuses] = useState<Record<number, 'pending' | 'ending' | 'done' | 'error'>>({});
  const [endErrors, setEndErrors] = useState<Record<number, { title: string; description: string }>>({});
  const [allCompleted, setAllCompleted] = useState(false);
  const [cachedResources, setCachedResources] = useState<Array<{ id: number; name: string }>>([]);
  const { endOwnSession, dialog: endFailedDialog } = useEndOwnSession({
    // Also after a later try from the dialog of a session whose device did not do its part.
    onEnded: (resourceId) => {
      setEndStatuses((prev) => ({ ...prev, [resourceId]: 'done' }));
      setEndErrors(({ [resourceId]: _ended, ...rest }) => rest);
      // "End all" reloads the lists once, after the last session.
      if (!isEndingAllRef.current) void queryClient.invalidateQueries({ queryKey: [useGetAllResourcesKey] });
    },
  });

  const {
    data: activeResourcesResponse,
    isLoading: isLoadingActiveResources,
    isFetching: isFetchingActiveResources,
  } = useGetAllResources(MY_SESSIONS_QUERY, undefined, {
    enabled: isModalOpen,
    refetchOnWindowFocus: false,
  });

  const activeResources = useMemo(() => activeResourcesResponse?.data ?? [], [activeResourcesResponse]);
  const successfulResources = useMemo(
    () => cachedResources.filter((resource) => endStatuses[resource.id] === 'done'),
    [cachedResources, endStatuses],
  );

  const isLoadingResources =
    isModalOpen && (isLoadingActiveResources || (!cachedResources.length && isFetchingActiveResources));

  useEffect(() => {
    if (!isModalOpen) return;
    if (!activeResources.length) return;

    setCachedResources((prev) => {
      const seen = new Set(prev.map((r) => r.id));
      const merged = [...prev];
      activeResources.forEach((r) => {
        if (!seen.has(r.id)) {
          merged.push({ id: r.id, name: r.name });
        }
      });
      return merged;
    });

    setEndStatuses((prev) => {
      const next: typeof prev = { ...prev };
      activeResources.forEach((resource) => {
        if (!next[resource.id]) {
          next[resource.id] = 'pending';
        }
      });
      return next;
    });
  }, [activeResources, isModalOpen]);

  const openConfirmModal = useCallback(() => {
    if (activeCount === 0) return;
    setIsModalOpen(true);
    setAllCompleted(false);
    setEndStatuses({});
    setEndErrors({});
    setCachedResources([]);
  }, [activeCount]);

  const confirmEndAll = useCallback(async () => {
    if (isEndingAll || isLoadingResources || cachedResources.length === 0) return;
    isEndingAllRef.current = true;
    setIsEndingAll(true);
    setEndErrors({});
    // Mark all as ending
    setEndStatuses((prev) => {
      const updated: typeof prev = { ...prev };
      cachedResources.forEach((r) => (updated[r.id] = 'ending'));
      return updated;
    });
    try {
      const results = await Promise.allSettled(
        cachedResources.map(async (r) => {
          try {
            const ended = await endOwnSession(r.id, r.name);
            setEndStatuses((prev) => ({ ...prev, [r.id]: 'done' }));
            setEndErrors((prev) => {
              if (!(r.id in prev)) return prev;
              const { [r.id]: _removed, ...rest } = prev;
              return rest;
            });
            return ended;
          } catch (err) {
            console.error('Failed to end session for resource', r.id, err);
            setEndStatuses((prev) => ({ ...prev, [r.id]: 'error' }));
            setEndErrors((prev) => ({ ...prev, [r.id]: endSessionErrorMessage(err) }));
            throw err;
          }
        }),
      );

      // Invalidate lists regardless of outcome
      isEndingAllRef.current = false;
      await queryClient.invalidateQueries({ queryKey: [useGetAllResourcesKey] });

      // If all succeeded -> show completion state and auto-close
      const rejectedResults = results.filter((r) => r.status === 'rejected');
      if (results.some((r) => r.status === 'fulfilled' && r.value?.endedDespite)) {
        // A machine may still be on: the warning about it must not stand next to a green check mark.
        if (rejectedResults.length === 0) setIsModalOpen(false);
      } else if (rejectedResults.length === 0) {
        setAllCompleted(true);
        toast.success({ title: t('endedAll.success') });
        setTimeout(() => setIsModalOpen(false), 1000);
      }
    } finally {
      isEndingAllRef.current = false;
      setIsEndingAll(false);
      refetch();
    }
  }, [
    cachedResources,
    endOwnSession,
    endSessionErrorMessage,
    isEndingAll,
    isLoadingResources,
    queryClient,
    refetch,
    t,
    toast,
  ]);

  let banner: ReactNode = null;
  if (isLoading || isFetching) {
    banner = (
      <div className="mb-4">
        <Alert status="default">
          <AlertContent>
            <AlertTitle>{t('loadingTitle')}</AlertTitle>
          </AlertContent>
          <div className="flex items-center gap-2">
            <Spinner />
            <span>{t('loadingDescription')}</span>
          </div>
        </Alert>
      </div>
    );
  } else if (activeCount > 0 || isModalOpen) {
    banner = (
      <div className="mb-4">
        <Alert status="warning">
          <AlertContent>
            <AlertTitle>{t('title', { count: activeCount })}</AlertTitle>
            <AlertDescription>{t('description', { count: activeCount })}</AlertDescription>
            <div className="mt-2 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <Button variant="primary" onPress={onShowMySessions}>
                {t('showMine')}
              </Button>
              <Button variant="danger-soft" isDisabled={endRestricted} onPress={openConfirmModal}>
                {t('endAll')}
              </Button>
            </div>
            <NetworkRestrictedHint actions={NetworkRestrictedAction.UsageEnd} className="mt-2" />
          </AlertContent>
        </Alert>
      </div>
    );
  }

  // The dialogs stay mounted while the banner reloads: two that mount in one go each make the other one inert.
  return (
    <>
      {banner}

      <StandardModal
        dialogProps={{ 'aria-label': allCompleted ? t('modal.completedTitle') : t('modal.title') }}
        isOpen={isModalOpen}
        onOpenChange={(open) => {
          if (!open && !isEndingAll) setIsModalOpen(false);
        }}
        size="md"
      >
        {({ close }) => (
          <>
            <ModalHeader>
              {allCompleted ? (
                <div className="flex items-center gap-2">
                  <Check className="h-5 w-5 text-green-500" /> {t('modal.completedTitle')}
                </div>
              ) : (
                t('modal.title')
              )}
            </ModalHeader>
            <ModalBody>
              {allCompleted ? (
                <div className="flex flex-col items-center justify-center py-6 gap-3">
                  <CheckCircle2 className="h-16 w-16 text-green-500" />
                </div>
              ) : isLoadingResources ? (
                <div className="flex items-center gap-2 py-2">
                  <Spinner /> {t('modal.loadingList')}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-sm text-default-500">{t('modal.description')}</div>
                  {successfulResources.length > 0 && (
                    <Alert status="success" className="text-sm">
                      <AlertContent>
                        <AlertTitle>{t('modal.successListTitle', { count: successfulResources.length })}</AlertTitle>
                      </AlertContent>
                      <div className="text-xs text-success-600">
                        {successfulResources.map((r) => r.name).join(', ')}
                      </div>
                    </Alert>
                  )}
                  <ul className="space-y-2">
                    {activeResources.map((r) => {
                      const status = endStatuses[r.id] ?? 'pending';
                      const errorInfo = endErrors[r.id];
                      return (
                        <li key={r.id} className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            {status === 'ending' && <Loader2 className="h-4 w-4 animate-spin text-warning" />}
                            {status === 'done' && <Check className="h-4 w-4 text-success" />}
                            {status === 'error' && <XCircle className="h-4 w-4 text-danger" />}
                            <span>{r.name}</span>
                          </div>
                          {status === 'error' && errorInfo && (
                            <Alert status="danger" className="text-sm">
                              <AlertContent>
                                <AlertTitle>{errorInfo.title}</AlertTitle>
                              </AlertContent>
                              <div className="text-xs text-danger-500">{errorInfo.description}</div>
                            </Alert>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </ModalBody>
            {!allCompleted && (
              <ModalFooter>
                <Button variant="ghost" onPress={close} isDisabled={isEndingAll}>
                  {t('modal.cancel')}
                </Button>
                <Button
                  variant="danger"
                  isPending={isEndingAll}
                  isDisabled={isLoadingResources || activeResources.length === 0}
                  onPress={confirmEndAll}
                >
                  {t('modal.confirm')}
                </Button>
              </ModalFooter>
            )}
          </>
        )}
      </StandardModal>
      {endFailedDialog}
    </>
  );
}
