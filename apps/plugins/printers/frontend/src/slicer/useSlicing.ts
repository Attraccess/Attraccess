// What a person does about slices, and what is wrong with it. Used by ProjectEditor.
import { useEffect, useState } from 'react';
import type { JobView, ProjectView } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { mayPass } from './ownChanges';
import { cancelJob, sliceFile } from './slicerApi';
import type { Draft, Saved } from './useDraft';
import { isQueued, useSliceJob } from './useSliceJob';

const isChange = (failure: unknown) => failure instanceof PrintersApiError && failure.code === 'project_changed';

export function useSlicing(
  project: ProjectView,
  draft: Draft,
  {
    saved,
    flush,
    isAwaiting,
    takePicture,
    onQueued,
  }: {
    saved: Saved;
    flush: (options?: { store?: boolean; look?: boolean }) => Promise<string>;
    isAwaiting: boolean;
    /** Draws the plate as it stands, for the file list. */
    takePicture: () => Promise<Blob | null>;
    onQueued: (job: JobView) => void;
  },
) {
  const { language } = usePrinterTranslations();
  const { job, isOfPlate, isBeyond, isForeign, set, reload } = useSliceJob(project, saved, isAwaiting);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A cancel that got no answer; told only while that slice still waits or runs. */
  const [uncancelled, setUncancelled] = useState<{ id: number; text: string } | null>(null);
  /** The server refused to slice: the project is another one by now. */
  const [isRefused, setIsRefused] = useState(false);

  // What looks like a change elsewhere may be a model of this editor that arrived late.
  useEffect(() => {
    if (isBeyond) void flush({ look: true }).catch(() => undefined);
  }, [isBeyond, flush]);

  const clear = () => {
    setError(null);
    setUncancelled(null);
    setIsRefused(false);
  };

  /** Asks for the slice; without an answer it may be queued all the same. */
  const send = async (revision: string) => {
    const before = job?.id;
    const picture = await takePicture().catch(() => null);
    try {
      return await sliceFile(project.id, project.printerId, revision, picture);
    } catch (failure) {
      if (!mayPass(failure)) throw failure;
      const found = (await reload()).data?.job;
      if (!found || found.id === before || found.outdated) throw failure;
      return found;
    }
  };

  /** Slices what is shown, also when it is edited and saved while the request is on its way. */
  const request = async () => {
    for (;;) {
      const revision = await flush({ store: true });
      try {
        const queued = await send(revision);
        await set(queued, revision);
        return queued;
      } catch (failure) {
        if (!isChange(failure) || (await flush({ look: true })) === revision) throw failure;
      }
    }
  };

  const slice = async () => {
    setBusy(true);
    clear();
    try {
      onQueued(await request());
    } catch (failure) {
      if (isChange(failure)) setIsRefused(true);
      else setError(errorText(failure, language));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!job) return;
    setUncancelled(null);
    const failed = await cancelJob(project.id, job.id).then(
      () => null,
      (failure: unknown) => ({ failure }),
    );
    const { data } = await reload();
    if (!failed) return;
    const text = errorText(failed.failure, language);
    if (!mayPass(failed.failure)) setError(text);
    // Without an answer it may be cancelled all the same.
    else if (isQueued(data?.job)) setUncancelled({ id: job.id, text });
  };

  const isSaved = saved.draft === draft;
  /** What is shown is not what the server has: another tab or device changed it. */
  const isChanged = isSaved && (isRefused || isForeign);
  const before = job?.previous;
  const isOfShown = isSaved && !isChanged && before?.revision === saved.revision && !before.outdated;
  return {
    job,
    /** The slice before a failed one, while its result still is there and of what is shown. */
    previous: isOfShown && before?.fileId !== null ? (before ?? null) : null,
    /** The last slice, when it was made from what is shown. */
    current: isSaved && !isChanged && isOfPlate ? job : null,
    isChanged,
    busy,
    error: error ?? (uncancelled && uncancelled.id === job?.id && isQueued(job) ? uncancelled.text : null),
    setError,
    /** Forgets what was wrong. */
    clear,
    slice,
    cancel,
    reload,
  };
}
