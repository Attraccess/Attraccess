import { Button, StandardDrawer, StatusDialog, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  StatisticsViewDto,
  StatisticsViewFiltersDto,
  useCreateStatisticsView,
  useDeleteStatisticsView,
  UseDashboardGetPinsKeyFn,
  UseGetStatisticsViewsKeyFn,
  useUpdateStatisticsView,
} from '@attraccess/react-query-client';
import { cn, DrawerBody, DrawerHeader, DrawerHeading, Popover } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { BookmarkIcon, ChevronDownIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSingleFlight } from '../../hooks/useSingleFlight';
import { useToastMessage } from '../../components/toastProvider';
import { SET_FILTER_CLASS } from './setFilterClass';
import { SavedViewsList } from './SavedViewsList';
import { BarLayout } from './useBarLayout';
import { useViewSummary } from './useViewSummary';
import { ViewNameDialog } from './ViewNameDialog';
import { VIEW_PARAM, withFilters } from './viewFilters';
import de from './de.json';
import en from './en.json';

interface SavedViewsProps {
  layout: BarLayout;
  views: { data?: StatisticsViewDto[]; isError: boolean; refetch: () => unknown };
  openView: StatisticsViewDto | undefined;
  isChanged: boolean;
  /** What a save stores: the filters shown, without people for viewers who cannot choose them. */
  current: StatisticsViewFiltersDto;
  /** The address has a filter that cannot be read, or not yet those of its view: there is nothing certain to save. */
  isSaveDisabled: boolean;
  canSeeOthers: boolean;
  hideNames: boolean;
  /** Names from the figures, for resources the viewer may not list. */
  knownResources?: { resourceId: number; resourceName: string }[];
}

type Dialog = { kind: 'new' } | { kind: 'rename' | 'delete'; view: StatisticsViewDto };

/** The button for the saved views: it opens them, and saves, renames and deletes them. */
export function SavedViews(props: Readonly<SavedViewsProps>) {
  const { t } = useTranslations({ de, en });
  const { layout, views, openView, isChanged, current, canSeeOthers, hideNames, knownResources } = props;
  const [isOpen, setIsOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog>();
  // Outlives the question, which still shows the name while it fades out.
  const [deleted, setDeleted] = useState<StatisticsViewDto>();
  const [, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const toast = useToastMessage();
  const isNarrow = layout === 'narrow';
  const triggerRef = useRef<HTMLButtonElement>(null);
  const singleFlight = useSingleFlight();
  const createView = useCreateStatisticsView();
  const updateView = useUpdateStatisticsView();
  const deleteView = useDeleteStatisticsView();
  const summaryOf = useViewSummary(dialog?.kind === 'new' ? [current] : [], {
    canSeeOthers,
    hideNames,
    knownResources,
  });

  /** The names also show on the dashboard tiles. */
  const reload = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: UseGetStatisticsViewsKeyFn() }),
      queryClient.invalidateQueries({ queryKey: UseDashboardGetPinsKeyFn() }),
    ]);

  const closeDialog = () => {
    setDialog(undefined);
    triggerRef.current?.focus();
  };
  const show = (next: Dialog) => {
    setIsOpen(false);
    setDialog(next);
    if (next.kind === 'delete') setDeleted(next.view);
  };
  const setViewParam = (id: number | undefined) =>
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        if (id === undefined) next.delete(VIEW_PARAM);
        else next.set(VIEW_PARAM, String(id));
        return next;
      },
      { replace: true },
    );

  /** One change at a time: a second press arrives before anything shows that the first one runs. */
  const once = (change: () => Promise<unknown>) =>
    singleFlight(async () => {
      try {
        await change();
      } catch {
        toast.error({ title: t('views.saveError') });
        await reload();
      }
    });

  const saveAsNew = async (name: string) => {
    const view = await createView.mutateAsync({ body: { name, filters: current } });
    await reload();
    // The address shows what was saved, also without people the viewer cannot choose.
    setSearchParams((params) => withFilters(params, view.filters, view.id), { replace: true });
    toast.success({ title: t('views.saved') });
  };
  const rename = async (id: number, name: string) => {
    await updateView.mutateAsync({ path: { id }, body: { name } });
    await reload();
    toast.success({ title: t('views.renamed') });
  };
  const saveChanges = (view: StatisticsViewDto) =>
    once(async () => {
      setIsOpen(false);
      await updateView.mutateAsync({ path: { id: view.id }, body: { filters: current } });
      await reload();
      toast.success({ title: t('views.saved') });
    });
  const toggleStart = (view: StatisticsViewDto) =>
    once(async () => {
      await updateView.mutateAsync({ path: { id: view.id }, body: { isStartView: !view.isStartView } });
      await reload();
    });
  const remove = (view: StatisticsViewDto) =>
    once(async () => {
      await deleteView.mutateAsync({ path: { id: view.id } }).catch((error: unknown) => {
        // Deleted elsewhere: it is gone, as asked.
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
      });
      await reload();
      if (view.id === openView?.id) setViewParam(undefined);
      closeDialog();
      toast.success({ title: t('views.deleted') });
    });

  const shownName = openView && !hideNames ? openView.name : undefined;
  const label = openView
    ? t(isChanged ? 'views.buttonChanged' : 'views.buttonOpen', { name: shownName ?? t('views.oneOpen') })
    : t('views.title');
  const isIconOnly = isNarrow || (layout === 'tight' && !openView);
  const trigger = (
    <Button
      ref={triggerRef}
      variant={openView ? 'secondary' : 'outline'}
      className={cn(
        openView && SET_FILTER_CLASS,
        !isIconOnly && 'max-w-full min-w-0 @max-[8rem]:w-9 @max-[8rem]:min-w-9 @max-[8rem]:px-0 [&>span]:min-w-0',
      )}
      isIconOnly={isIconOnly}
      aria-label={label}
      onPress={isNarrow ? () => setIsOpen(true) : undefined}
      data-cy="statistics-views-button"
    >
      <BookmarkIcon
        className={cn('size-4 shrink-0', !isIconOnly && 'hidden @max-[8rem]:block')}
        fill={openView ? 'currentColor' : 'none'}
        aria-hidden
      />
      {!isIconOnly && (
        <>
          <span className="max-w-48 truncate @max-[8rem]:hidden">{shownName ?? t('views.title')}</span>
          <ChevronDownIcon className="size-4 shrink-0 @max-[8rem]:hidden" aria-hidden />
        </>
      )}
    </Button>
  );
  const maySaveChanges = !!openView && (canSeeOthers || openView.filters.userIds.length === 0);
  const list = (
    <SavedViewsList
      views={views.data}
      isError={views.isError}
      onRetry={() => void views.refetch()}
      openViewId={openView?.id}
      isChanged={isChanged}
      canSeeOthers={canSeeOthers}
      hideNames={hideNames}
      knownResources={knownResources}
      onOpen={(view) => {
        setIsOpen(false);
        // Opening what is already shown is no new step in the history.
        const isShown = view.id === openView?.id && !isChanged;
        setSearchParams((params) => withFilters(params, view.filters, view.id), { replace: isShown });
      }}
      onSaveAsNew={() => show({ kind: 'new' })}
      onSaveChanges={maySaveChanges && !props.isSaveDisabled ? () => void saveChanges(openView) : undefined}
      isSaveDisabled={props.isSaveDisabled}
      onRename={(view) => show({ kind: 'rename', view })}
      onToggleStart={(view) => void toggleStart(view)}
      onDelete={(view) => show({ kind: 'delete', view })}
    />
  );

  return (
    <>
      {isNarrow ? (
        <>
          {trigger}
          <StandardDrawer isOpen={isOpen} onOpenChange={setIsOpen}>
            <DrawerHeader>
              <DrawerHeading>{t('views.title')}</DrawerHeading>
            </DrawerHeader>
            <DrawerBody>{list}</DrawerBody>
          </StandardDrawer>
        </>
      ) : (
        <Popover isOpen={isOpen} onOpenChange={setIsOpen}>
          {trigger}
          <Popover.Content placement="bottom end" className="flex w-80 max-w-[calc(100vw-2rem)] flex-col">
            {/* Only the list of views scrolls, so that saving stays reachable in a short window. */}
            <Popover.Dialog aria-label={t('views.title')} className="flex min-h-0 flex-col">
              {list}
            </Popover.Dialog>
          </Popover.Content>
        </Popover>
      )}

      {dialog?.kind === 'new' && (
        <ViewNameDialog title={t('views.saveTitle')} initialName="" onSave={saveAsNew} onClose={closeDialog}>
          <p className="text-sm">{summaryOf(current)}</p>
          <p className="text-sm text-muted">
            {current.period === 'custom'
              ? t('views.fixedHint')
              : t('views.movingHint', { period: t(`period.${current.period}`) })}
          </p>
        </ViewNameDialog>
      )}
      {dialog?.kind === 'rename' && (
        <ViewNameDialog
          title={t('views.renameTitle')}
          initialName={dialog.view.name}
          onSave={(name) => rename(dialog.view.id, name)}
          onClose={closeDialog}
        />
      )}
      <StatusDialog
        isOpen={dialog?.kind === 'delete'}
        onClose={closeDialog}
        status="error"
        title={t('views.deleteTitle', { name: deleted?.name })}
        action={{
          label: t('views.delete'),
          onPress: () => dialog?.kind === 'delete' && remove(dialog.view),
          isPending: deleteView.isPending,
          'data-cy': 'statistics-view-delete-confirm',
        }}
      >
        {t('views.deleteDescription')}
      </StatusDialog>
    </>
  );
}
