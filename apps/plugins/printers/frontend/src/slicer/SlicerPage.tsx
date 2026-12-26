// The slicer page of a printer: its projects, or one of them.
import { useQuery } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useParams } from 'react-router-dom';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { ProjectEditor } from './ProjectEditor';
import { ProjectList } from './ProjectList';
import { fetchProject, fetchSlicer, slicerPath } from './slicerApi';

/** The id in the address, or null for anything that is none. */
const idOf = (value: string | undefined): number | null => (/^\d{1,9}$/.test(value ?? '') ? Number(value) : null);

/** A refusal stays one, so asking again only keeps the person waiting. */
const retry = (count: number, failure: Error) =>
  !(failure instanceof PrintersApiError && failure.status < 500) && count < 2;

export function SlicerPage() {
  const { t, language } = usePrinterTranslations();
  const params = useParams();
  const printerId = idOf(params['printerId']);
  const projectId = idOf(params['projectId']);
  const unknown = printerId === null || (!!params['projectId'] && projectId === null);
  const context = useQuery({
    queryKey: ['printers', 'slicer', printerId],
    queryFn: () => fetchSlicer(printerId as number),
    enabled: !unknown,
    retry,
  });
  const project = useQuery({
    queryKey: ['printers', 'project', printerId, projectId],
    queryFn: () => fetchProject(printerId as number, projectId as number),
    enabled: !unknown && projectId !== null && !!context.data,
    retry,
    // The editor holds the newer state; fetched anew only when it is opened again.
    staleTime: Infinity,
    gcTime: 0,
  });

  const failure = context.error ?? project.error;
  const body = () => {
    // A missing page without words of the plugin's own would show the host's English.
    if (unknown || (failure instanceof PrintersApiError && failure.status === 404 && !failure.text))
      return <StatusAlert status="warning" title={t('slicer.notFound')} />;
    if (failure) return <StatusAlert status="danger" title={errorText(failure, language)} />;
    if (context.data === undefined) return <Spinner />;
    if (context.data === null) return <StatusAlert status="warning" title={t('slicer.notOffered')} />;
    if (projectId === null) return <ProjectList printerId={printerId as number} />;
    if (!project.data) return <Spinner />;
    return <ProjectEditor key={project.data.id} project={project.data} context={context.data} />;
  };

  // Fixed targets: going back in the history would return to the project that was just left.
  const home = () => {
    if (context.data?.resourceId) return `/resources/${context.data.resourceId}`;
    return context.data ? `/devices/printers/${printerId}` : '/';
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-4">
      <PageHeader
        title={project.data?.name ?? t('slicer.title')}
        subtitle={context.data?.printerName}
        backTo={printerId !== null && params['projectId'] ? slicerPath(printerId) : home()}
        noMargin
      />
      {body()}
    </div>
  );
}
