// What a person does about slices, and what is wrong with it. Used by ProjectEditor.
import { useState } from 'react';
import type { JobView, ProjectView } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { cancelJob, sliceProject } from './slicerApi';
import type { Draft, Saved } from './useDraft';
import { useSliceJob } from './useSliceJob';

export function useSlicing(
  project: ProjectView,
  draft: Draft,
  { saved, flush, onQueued }: { saved: Saved; flush: () => Promise<string>; onQueued: (job: JobView) => void },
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

  const slice = async () => {
    setBusy(true);
    clear();
    try {
      const queued = await sliceProject(project.printerId, project.id, await flush());
      await set(queued);
      onQueued(queued);
    } catch (failure) {
      if (failure instanceof PrintersApiError && failure.code === 'project_changed') setIsRefused(true);
      else setError(errorText(failure, language));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!job) return;
    await cancelJob(project.printerId, project.id, job.id).catch((failure) => setError(errorText(failure, language)));
    await reload();
  };

  const isSaved = saved.draft === draft;
  /** What is shown is not what the server has: another tab or device changed it. */
  const isChanged = isSaved && (isRefused || isForeign);
  return {
    job,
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
