// The slicer page of a printer: its projects, or one of them.
import { useQuery } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useNavigate, useParams } from 'react-router-dom';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { ProjectEditor } from './ProjectEditor';
import { ProjectList } from './ProjectList';
import { fetchProject, fetchSlicer, slicerPath } from './slicerApi';

export function SlicerPage() {
  const { t, language } = usePrinterTranslations();
  const navigate = useNavigate();
  const params = useParams();
  const printerId = Number(params['printerId']);
  const projectId = params['projectId'] ? Number(params['projectId']) : null;
  const context = useQuery({ queryKey: ['printers', 'slicer', printerId], queryFn: () => fetchSlicer(printerId) });
  const project = useQuery({
    queryKey: ['printers', 'project', printerId, projectId],
    queryFn: () => fetchProject(printerId, projectId ?? 0),
    enabled: projectId !== null && !!context.data,
    // The editor holds the newer state; fetched anew only when it is opened again.
    staleTime: Infinity,
    gcTime: 0,
  });

  const failure = context.error ?? project.error;
  const body = () => {
    if (failure) return <StatusAlert status="danger" title={errorText(failure, language)} />;
    if (context.data === undefined) return <Spinner />;
    if (context.data === null) return <StatusAlert status="warning" title={t('slicer.notOffered')} />;
    if (projectId === null) return <ProjectList printerId={printerId} />;
    if (!project.data) return <Spinner />;
    return <ProjectEditor key={project.data.id} project={project.data} context={context.data} />;
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-4">
      <PageHeader
        title={project.data?.name ?? t('slicer.title')}
        subtitle={context.data?.printerName}
        backTo={projectId === null ? undefined : slicerPath(printerId)}
        onBack={projectId === null ? () => navigate(-1) : undefined}
        noMargin
      />
      {body()}
    </div>
  );
}
