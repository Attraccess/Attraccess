// The slicer page: the person's files, or one of them in the editor for one printer. Which printer is in the address,
// as is the resource the person came from.
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { ProjectHead, SlicerContext } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { RefreshNotice } from '../shared/RefreshNotice';
import { LibraryList } from './LibraryList';
import { LibraryNotices } from './LibraryNotices';
import { PrinterChooser } from './PrinterChooser';
import { projectKey, savesDone, slicerOverviewKey, standingsKey } from './projectCache';
import { ProjectEditor } from './ProjectEditor';
import { fetchFileOn, fetchHead, fetchOverview, fetchSlicer, fetchStandings, slicerPath } from './slicerApi';

/** How soon to look again for a slicer or a printer that is away. */
const AWAY_MS = 15_000;

/** The id in the address, or null for anything that is none. */
const idOf = (value: string | null | undefined): number | null =>
  /^\d{1,9}$/.test(value ?? '') ? Number(value) : null;

/** A refusal stays one, so asking again only keeps the person waiting. */
const retry = (count: number, failure: Error) =>
  !(failure instanceof PrintersApiError && failure.status < 500) && count < 2;

/** A page the plugin does not know, or a file that is not there for this person; other refusals say more. */
const isMissing = (failure: unknown) =>
  failure instanceof PrintersApiError &&
  failure.status === 404 &&
  (failure.code === undefined || failure.code === 'project_missing');

export function SlicerPage() {
  const params = useParams();
  const [search] = useSearchParams();
  const { t } = usePrinterTranslations();
  const fileId = idOf(params['fileId']);
  const printerId = idOf(search.get('printer'));
  const from = idOf(search.get('from'));

  if (params['fileId'] && fileId === null) return <StatusAlert status="warning" title={t('slicer.notFound')} />;
  if (fileId === null) return <LibraryList printerId={printerId} from={from} />;
  return <FilePage key={fileId} fileId={fileId} named={search.get('printer')} from={from} />;
}

/**
 * What slicing needs to know about the printer. `known` stays when it is refused later: an open file must not vanish
 * with it.
 */
function useSlicerContext(printerId: number | null) {
  const query = useQuery({
    queryKey: ['printers', 'slicer', printerId],
    queryFn: () => fetchSlicer(printerId as number),
    enabled: printerId !== null,
    retry,
    refetchInterval: ({ state: { data } }) => (data && (!data.available || data.noMaterials) ? AWAY_MS : false),
  });
  const [last, setLast] = useState<SlicerContext | null>(null);
  if (query.data && query.data !== last) setLast(query.data);
  return { ...query, known: query.data ?? (last?.printerId === printerId ? last : null) };
}

function FilePage({ fileId, named, from }: { fileId: number; named: string | null; from: number | null }) {
  const asked = idOf(named);
  const { t, language } = usePrinterTranslations();
  const navigate = useNavigate();
  const head = useQuery({
    queryKey: ['printers', 'head', fileId],
    queryFn: () => fetchHead(fileId),
    retry,
    staleTime: Infinity,
    gcTime: 0,
  });
  const standings = useQuery({ queryKey: standingsKey(fileId), queryFn: () => fetchStandings(fileId), retry });
  const offered = (id: number | null | undefined) => standings.data?.find((item) => item.id === id)?.id;
  // From the address, else the one last used, else the only one.
  const printerId =
    head.data && standings.data
      ? (offered(asked) ?? offered(head.data.printerId) ?? (standings.data.length === 1 ? standings.data[0].id : null))
      : null;
  // An address that names another printer than the one shown is put right.
  const isMisnamed = named !== null && printerId !== null && named !== String(printerId) && !standings.isFetching;
  useEffect(() => {
    if (isMisnamed) navigate(slicerPath(fileId, printerId as number, from), { replace: true });
  }, [isMisnamed, fileId, printerId, from, navigate]);
  const context = useSlicerContext(printerId);
  const view = useQuery({
    queryKey: projectKey(fileId, printerId ?? 0),
    queryFn: async () => {
      await savesDone(fileId);
      return fetchFileOn(fileId, printerId as number);
    },
    enabled: printerId !== null && !!context.known,
    retry,
    // The editor holds the newer state; fetched anew only when it is opened again.
    staleTime: Infinity,
    gcTime: 0,
  });
  // Who has no printer to open the file with is told why, so the overview is asked only then.
  const overview = useQuery({
    queryKey: slicerOverviewKey,
    queryFn: fetchOverview,
    enabled: standings.data?.length === 0,
  });
  const failure = head.error ?? standings.error ?? context.error ?? view.error;
  const list = slicerPath(undefined, from === null ? null : printerId, from);
  const open = (next: number) => navigate(slicerPath(fileId, next, from), { replace: true });

  const content = () => {
    const known = context.known;
    // What is open stays open whatever goes wrong with reading it again.
    if (known && view.data)
      return (
        <>
          {context.data === null && <StatusAlert status="warning" title={t('slicer.notOffered')} />}
          <RefreshNotice error={failure} />
          <ProjectEditor
            key={`${fileId}:${view.data.printerId}`}
            project={view.data}
            context={known}
            isOwn={head.data?.isOwn !== false}
            isNewHere={view.data.isNew && !!head.data?.printerId && head.data.printerId !== view.data.printerId}
            onPrinter={open}
          />
        </>
      );
    if (isMissing(failure)) return <StatusAlert status="warning" title={t('slicer.notFound')} />;
    if (failure) return <StatusAlert status="danger" title={errorText(failure, language)} />;
    if (standings.data?.length === 0) {
      if (overview.data && !overview.data.configured) return <LibraryNotices overview={overview.data} />;
      if (overview.isLoading) return <Spinner />;
      return <StatusAlert status="warning" title={t('slicer.noPrinter')} />;
    }
    if (context.data === null) return <StatusAlert status="warning" title={t('slicer.notOffered')} />;
    if (head.data && standings.data && printerId === null)
      return (
        <PrinterChooser
          fileId={fileId}
          objects={(head.data as ProjectHead).objects}
          selected={null}
          onSelect={open}
          onClose={() => navigate(list)}
        />
      );
    return <Spinner />;
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-4">
      <PageHeader title={view.data?.name ?? head.data?.name ?? t('slicer.title')} backTo={list} noMargin />
      {content()}
    </div>
  );
}
