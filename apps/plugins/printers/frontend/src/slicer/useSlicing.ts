// What a person does about slices, and what is wrong with it. Used by ProjectEditor.
import { useState } from 'react';
import type { JobView, ProjectView } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { cancelJob, sliceFile } from './slicerApi';
import type { Draft, Saved } from './useDraft';
import { useSliceJob } from './useSliceJob';

const isChange = (failure: unknown) => failure instanceof PrintersApiError && failure.code === 'project_changed';

export function useSlicing(
  project: ProjectView,
  draft: Draft,
  {
    saved,
    flush,
    takePicture,
    onQueued,
  }: {
    saved: Saved;
    flush: () => Promise<string>;
    /** Draws the plate as it stands, for the file list. */
    takePicture: () => Promise<Blob | null>;
    onQueued: (job: JobView) => void;
  },
) {
  const { language } = usePrinterTranslations();
  const { job, isOfPlate, isForeign, set, reload } = useSliceJob(project, saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The server refused to slice: the project is another one by now. */
  const [isRefused, setIsRefused] = useState(false);

  const clear = () => {
    setError(null);
    setIsRefused(false);
  };

  /** Slices what is shown, also when it is edited and saved while the request is on its way. */
  const request = async () => {
    for (;;) {
      const revision = await flush();
      try {
        const picture = await takePicture().catch(() => null);
        const queued = await sliceFile(project.id, project.printerId, revision, picture);
        await set(queued, revision);
        return queued;
      } catch (failure) {
        if (!isChange(failure) || (await flush()) === revision) throw failure;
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
    await cancelJob(project.id, job.id).catch((failure) => setError(errorText(failure, language)));
    await reload();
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
    error,
    setError,
    /** Forgets what was wrong. */
    clear,
    slice,
    cancel,
    reload,
  };
}
