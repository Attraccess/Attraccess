import { StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { StatisticsViewDto } from '@attraccess/react-query-client';
import { useSelectionNames } from './useSelectionNames';
import de from './de.json';
import en from './en.json';

interface ViewNoticesProps {
  openView: StatisticsViewDto | undefined;
  /** The filters shown. */
  userIds: number[];
  resourceIds: number[];
  groupId: number | undefined;
  groups: { id: number }[] | undefined;
  knownResources?: { resourceId: number; resourceName: string }[];
  canSeeOthers: boolean;
  /** The address asked for a saved view, and the standard figures are shown instead. */
  hasViewFailed: boolean;
  isViewGone: boolean;
}

/** What a reader has to know about the figures of a saved view that the filter bar does not say. */
export function ViewNotices(props: Readonly<ViewNoticesProps>) {
  const { t } = useTranslations({ de, en });
  const { openView, canSeeOthers, groupId, groups } = props;
  // Only entries the view saved and that still limit the figures.
  const userIds = canSeeOthers ? props.userIds.filter((id) => openView?.filters.userIds.includes(id)) : [];
  const resourceIds = props.resourceIds.filter((id) => openView?.filters.resourceIds.includes(id));
  const names = useSelectionNames({
    // The whole selection, as the filter bar asks for it, so that one request answers both.
    userIds: userIds.length > 0 ? props.userIds : [],
    resourceIds: props.resourceIds,
    knownResources: props.knownResources,
    hideNames: false,
  });

  const hasUnknown =
    userIds.some(names.isUnknownPerson) ||
    // The figures may name a resource the viewer cannot list, so nothing is unknown before they are there.
    (!!props.knownResources && resourceIds.some(names.isUnknownResource)) ||
    (groupId !== undefined &&
      groupId === openView?.filters.groupId &&
      !!groups &&
      !groups.some(({ id }) => id === groupId));
  const onlyOwn = !canSeeOthers && !!openView && openView.filters.userIds.length > 0;

  return (
    <>
      {hasUnknown && (
        <StatusAlert status="warning" title={t('views.unknownEntries')} data-cy="statistics-view-unknown" />
      )}
      {onlyOwn && <StatusAlert status="warning" title={t('views.onlyOwn')} data-cy="statistics-view-only-own" />}
      {props.hasViewFailed && (
        <StatusAlert status="warning" title={t('views.failed')} role="alert" data-cy="statistics-view-failed" />
      )}
      {props.isViewGone && <StatusAlert status="warning" title={t('views.gone')} data-cy="statistics-view-gone" />}
    </>
  );
}
