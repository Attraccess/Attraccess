import { Button, TableRowActions, useTranslations } from '@attraccess/plugins-frontend-ui';
import { StatisticsViewDto } from '@attraccess/react-query-client';
import { cn, Spinner } from '@heroui/react';
import { PencilIcon, PlusIcon, SaveIcon, StarIcon, StarOffIcon, Trash2Icon } from 'lucide-react';
import { useViewSummary } from './useViewSummary';
import de from './de.json';
import en from './en.json';

interface SavedViewsListProps {
  views: StatisticsViewDto[] | undefined;
  isError: boolean;
  onRetry: () => void;
  openViewId: number | undefined;
  isChanged: boolean;
  canSeeOthers: boolean;
  hideNames: boolean;
  knownResources?: { resourceId: number; resourceName: string }[];
  onOpen: (view: StatisticsViewDto) => void;
  onSaveAsNew: () => void;
  /** Undefined where the open view cannot take the filters shown. */
  onSaveChanges?: () => void;
  isSaveDisabled: boolean;
  onRename: (view: StatisticsViewDto) => void;
  onToggleStart: (view: StatisticsViewDto) => void;
  onDelete: (view: StatisticsViewDto) => void;
}

/** The saved views with their actions, and the ways to save what is shown. */
export function SavedViewsList(props: Readonly<SavedViewsListProps>) {
  const { t } = useTranslations({ de, en });
  const { views, openViewId, isChanged } = props;
  const summaryOf = useViewSummary(
    (views ?? []).map((view) => view.filters),
    props,
  );
  const openView = views?.find((view) => view.id === openViewId);

  const renderViews = () => {
    if (!views) {
      if (!props.isError) return <Spinner size="sm" aria-label={t('loading')} />;
      return (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p role="alert">{t('views.loadError')}</p>
          <Button size="sm" variant="secondary" onPress={props.onRetry}>
            {t('retry')}
          </Button>
        </div>
      );
    }
    if (views.length === 0) return <p className="text-sm text-muted">{t('views.empty')}</p>;
    return (
      <ul className="flex max-h-[50vh] min-h-12 flex-col gap-1 overflow-y-auto">
        {views.map((view) => (
          <li key={view.id} className="flex items-center gap-1" data-cy="statistics-view">
            <Button
              variant={view.id === openViewId ? 'secondary' : 'ghost'}
              className="h-auto min-w-0 flex-1 justify-start py-1.5 text-left [&>span]:min-w-0"
              aria-current={view.id === openViewId ? 'true' : undefined}
              onPress={() => props.onOpen(view)}
              data-cy="statistics-view-open"
            >
              <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-1">
                  <span className={cn('truncate', view.id === openViewId && 'font-semibold')}>{view.name}</span>
                  {view.isStartView && (
                    <>
                      <StarIcon className="size-3.5 shrink-0" fill="currentColor" aria-hidden />
                      <span className="sr-only">{t('views.startView')}</span>
                    </>
                  )}
                  {view.id === openViewId && isChanged && (
                    <span className="shrink-0 text-xs text-muted">· {t('views.changed')}</span>
                  )}
                </span>
                <span className="truncate text-xs text-muted">{summaryOf(view.filters)}</span>
              </span>
            </Button>
            <TableRowActions
              itemName={view.name}
              data-cy="statistics-view-actions"
              actions={[
                { key: 'rename', label: t('views.rename'), icon: PencilIcon, onPress: () => props.onRename(view) },
                {
                  key: 'start',
                  label: t(view.isStartView ? 'views.stopStart' : 'views.useAsStart'),
                  icon: view.isStartView ? StarOffIcon : StarIcon,
                  onPress: () => props.onToggleStart(view),
                },
                {
                  key: 'delete',
                  label: t('views.delete'),
                  icon: Trash2Icon,
                  tone: 'danger',
                  onPress: () => props.onDelete(view),
                },
              ]}
            />
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-2" data-cy="statistics-views-list">
      {renderViews()}
      <div className="flex flex-col gap-1 border-t border-border pt-2">
        {openView && isChanged && props.onSaveChanges && (
          <Button
            variant="ghost"
            className="h-auto justify-start py-1.5 text-left whitespace-normal"
            onPress={props.onSaveChanges}
            data-cy="statistics-view-save-changes"
          >
            <SaveIcon className="size-4 shrink-0" aria-hidden />
            {t('views.saveChanges', { name: openView.name })}
          </Button>
        )}
        <Button
          variant="ghost"
          className="justify-start"
          onPress={props.onSaveAsNew}
          isDisabled={props.isSaveDisabled || !views}
          data-cy="statistics-view-save-as"
        >
          <PlusIcon className="size-4" aria-hidden />
          {t('views.saveAsNew')}
        </Button>
      </div>
    </div>
  );
}
