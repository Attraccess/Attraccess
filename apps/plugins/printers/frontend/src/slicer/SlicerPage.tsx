// The slicer page: the person's files, or one of them in the editor for one printer. Which printer is in the address,
// as is the resource the person came from.
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Spinner } from '@heroui/react';
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { ProjectHead, SlicerContext } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { RefreshNotice } from '../shared/RefreshNotice';
import { TitleBar } from './EditorHeader';
import { LibraryList } from './LibraryList';
import { LibraryNotices } from './LibraryNotices';
import { Note } from './Note';
import { PrinterChooser } from './PrinterChooser';
import { AWAY_MS, projectKey, savesDone, slicerOverviewKey, standingsKey } from './projectCache';
import { ProjectEditor } from './ProjectEditor';
import {
  fetchFileOn,
  fetchHead,
  fetchOverview,
  fetchSlicer,
  fetchStandings,
  slicerPath,
  type PrinterStanding,
} from './slicerApi';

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

  if (params['fileId'] && fileId === null)
    return (
      <PlainPage title={t('slicer.title')} backTo={slicerPath(undefined, printerId, from)}>
        <StatusAlert status="warning" title={t('slicer.notFound')} />
      </PlainPage>
    );
  if (fileId === null) return <LibraryList printerId={printerId} from={from} />;
  return <FilePage key={fileId} fileId={fileId} named={search.get('printer')} from={from} />;
}

/** The page while there is no editor on it, with the same bar at its top. */
function PlainPage({ title, backTo, children }: { title: string; backTo: string; children: ReactNode }) {
  return (
    <div className="pr:flex pr:h-full pr:flex-col">
      <TitleBar title={title} backTo={backTo} isPlain />
      <div className="pr:flex pr:min-h-0 pr:flex-1 pr:flex-col pr:gap-4 pr:overflow-y-auto pr:p-4">{children}</div>
    </div>
  );
}

const Waiting = () => <Spinner className="pr:m-auto" />;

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

/** The printer asked for, else the one last used, else the only one; null when none of them is offered. */
function printerToOpen(offered: PrinterStanding[], asked: number | null, last: number | null): number | null {
  const known = [asked, last].find((id) => offered.some((item) => item.id === id));
  return known ?? (offered.length === 1 ? offered[0].id : null);
}

/** Whose file it is; one's own until the server says otherwise. */
const ownerOf = (head: ProjectHead | undefined) =>
  head?.isOwn === false ? { isOwn: false, owner: head.owner } : { isOwn: true, owner: null };

/** What is to be told about the open file that the editor cannot know. */
function PageNotes({
  otherShown,
  isNotOffered,
  failure,
}: {
  /** The printer shown instead of the one that was asked for. */
  otherShown: string | null;
  isNotOffered: boolean;
  /** Why something could not be read again. */
  failure: Error | null;
}) {
  const { t } = usePrinterTranslations();
  return (
    <>
      {otherShown !== null && <Note status="warning">{t('slicer.printer.otherShown', { name: otherShown })}</Note>}
      {isNotOffered && <Note status="warning">{t('slicer.notOffered')}</Note>}
      <RefreshNotice error={failure} />
    </>
  );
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
  /** The printer the editor is open for, and the one the file was shown on before that. */
  const [shown, setShown] = useState<{ on: number | null; before: number | null }>({ on: null, before: null });
  // What is open stays open when its printer is no longer offered.
  const isKept = shown.on !== null && (asked === null || asked === shown.on);
  // A printer that is offered since the list was kept: the new list knows it.
  const isOffered = !!standings.data?.some((item) => item.id === asked);
  const isLearning = asked !== null && !isOffered && standings.isFetching;
  const found =
    head.data && standings.data && !isLearning ? printerToOpen(standings.data, asked, head.data.printerId) : null;
  const printerId = isKept ? shown.on : found;
  // An address that names another printer than the one shown is put right.
  const isMisnamed = named !== null && printerId !== null && named !== String(printerId) && !standings.isFetching;
  /** The address asked for a printer that is not offered; told until another one is chosen. */
  const [isOtherShown, setOtherShown] = useState(false);
  useEffect(() => {
    if (!isMisnamed) return;
    if (asked !== null) setOtherShown(true);
    navigate(slicerPath(fileId, printerId as number, from), { replace: true });
  }, [isMisnamed, asked, fileId, printerId, from, navigate]);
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
  if (view.data && view.data.printerId !== shown.on) setShown({ on: view.data.printerId, before: shown.on });
  const before = shown.before ?? head.data?.printerId ?? null;
  // Who has no printer to open the file with is told why, so the overview is asked only then.
  const overview = useQuery({
    queryKey: slicerOverviewKey,
    queryFn: fetchOverview,
    enabled: standings.data?.length === 0,
  });
  const failure = head.error ?? standings.error ?? context.error ?? view.error;
  const list = slicerPath(undefined, from === null ? null : printerId, from);
  const open = (next: number) => {
    setOtherShown(false);
    navigate(slicerPath(fileId, next, from), { replace: true });
  };

  // What is open stays open whatever goes wrong with reading it again.
  if (context.known && view.data)
    return (
      <ProjectEditor
        key={`${fileId}:${view.data.printerId}`}
        project={view.data}
        context={context.known}
        {...ownerOf(head.data)}
        isNewHere={view.data.isNew && before !== null && before !== view.data.printerId}
        isChanged={shown.before !== null}
        backTo={list}
        notes={
          <PageNotes
            otherShown={isOtherShown ? context.known.printerName : null}
            isNotOffered={context.data === null}
            failure={failure}
          />
        }
        onPrinter={open}
      />
    );

  const content = () => {
    if (isMissing(failure)) return <StatusAlert status="warning" title={t('slicer.notFound')} />;
    if (failure) return <StatusAlert status="danger" title={errorText(failure, language)} />;
    if (standings.data?.length === 0) {
      if (overview.data && !overview.data.configured) return <LibraryNotices overview={overview.data} />;
      if (overview.isLoading) return <Waiting />;
      return <StatusAlert status="warning" title={t('slicer.noPrinter')} />;
    }
    if (context.data === null) return <StatusAlert status="warning" title={t('slicer.notOffered')} />;
    if (head.data && standings.data && printerId === null && !isLearning)
      return (
        <PrinterChooser
          fileId={fileId}
          objects={(head.data as ProjectHead).objects}
          selected={null}
          onSelect={open}
          onClose={() => navigate(list)}
        />
      );
    return <Waiting />;
  };

  return (
    <PlainPage title={view.data?.name ?? head.data?.name ?? t('slicer.title')} backTo={list}>
      {content()}
    </PlainPage>
  );
}
