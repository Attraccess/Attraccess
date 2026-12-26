// The slicer page of a printer: its projects, or one of them.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useParams } from 'react-router-dom';
import type { ProjectView, SlicerContext } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { RefreshNotice } from '../shared/RefreshNotice';
import { projectKey, savesDone } from './projectCache';
import { ProjectEditor } from './ProjectEditor';
import { ProjectList } from './ProjectList';
import { fetchProject, fetchSlicer, slicerPath } from './slicerApi';

/** How soon to look again for a slicer or a printer that is away. */
const AWAY_MS = 15_000;

/** The id in the address, or null for anything that is none. */
const idOf = (value: string | undefined): number | null => (/^\d{1,9}$/.test(value ?? '') ? Number(value) : null);

/** A refusal stays one, so asking again only keeps the person waiting. */
const retry = (count: number, failure: Error) =>
  !(failure instanceof PrintersApiError && failure.status < 500) && count < 2;

/** A page the plugin does not know: its own refusals have a code and say more. */
const isMissing = (failure: unknown) =>
  failure instanceof PrintersApiError && failure.status === 404 && failure.code === undefined;

/**
 * What slicing needs to know about the printer. `known` stays when it is refused later: an open project must not vanish
 * with it.
 */
function useSlicerContext(printerId: number | null, enabled: boolean) {
  const query = useQuery({
    queryKey: ['printers', 'slicer', printerId],
    queryFn: () => fetchSlicer(printerId as number),
    enabled,
    retry,
    refetchInterval: ({ state: { data } }) => (data && (!data.available || data.noMaterials) ? AWAY_MS : false),
  });
  const [last, setLast] = useState<SlicerContext | null>(null);
  if (query.data && query.data !== last) setLast(query.data);
  return { ...query, known: query.data ?? (last?.printerId === printerId ? last : null) };
}

export function SlicerPage() {
  const { t } = usePrinterTranslations();
  const params = useParams();
  const printerId = idOf(params['printerId']);
  const projectId = idOf(params['projectId']);
  const unknown = printerId === null || (!!params['projectId'] && projectId === null);
  const context = useSlicerContext(printerId, !unknown);
  const { known } = context;
  const project = useQuery({
    queryKey: projectKey(printerId ?? 0, projectId ?? 0),
    queryFn: async () => {
      await savesDone(projectId as number);
      return fetchProject(printerId as number, projectId as number);
    },
    enabled: !unknown && projectId !== null && !!known,
    retry,
    // The editor holds the newer state; fetched anew only when it is opened again.
    staleTime: Infinity,
    gcTime: 0,
  });

  // Fixed targets: going back in the history would return to the project that was just left.
  const home = () => {
    if (known?.resourceId) return `/resources/${known.resourceId}`;
    return known ? `/devices/printers/${printerId}` : '/';
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-4">
      <PageHeader
        title={project.data?.name ?? t('slicer.title')}
        subtitle={known?.printerName}
        backTo={printerId !== null && params['projectId'] ? slicerPath(printerId) : home()}
        noMargin
      />
      {unknown ? (
        <StatusAlert status="warning" title={t('slicer.notFound')} />
      ) : (
        <PageContent
          printerId={printerId}
          isList={projectId === null}
          context={known}
          isOffered={context.data !== null}
          project={project.data}
          failure={context.error ?? project.error}
        />
      )}
    </div>
  );
}

function PageContent({
  printerId,
  isList,
  context,
  isOffered,
  project,
  failure,
}: {
  printerId: number;
  isList: boolean;
  context: SlicerContext | null;
  /** False: slicing is not, or no longer, available to this person. */
  isOffered: boolean;
  project: ProjectView | undefined;
  failure: Error | null;
}) {
  const { t, language } = usePrinterTranslations();
  const notOffered = !isOffered && <StatusAlert status="warning" title={t('slicer.notOffered')} />;
  // What is open stays open whatever goes wrong with reading it again.
  if (context && project)
    return (
      <>
        {notOffered}
        <RefreshNotice error={failure} />
        <ProjectEditor key={project.id} project={project} context={context} />
      </>
    );
  if (context && isList && isOffered)
    return (
      <>
        <RefreshNotice error={failure} />
        <ProjectList printerId={printerId} />
      </>
    );
  // Without words of the plugin's own a missing page would show the host's English.
  if (isMissing(failure)) return <StatusAlert status="warning" title={t('slicer.notFound')} />;
  if (failure) return <StatusAlert status="danger" title={errorText(failure, language)} />;
  return notOffered || <Spinner />;
}
