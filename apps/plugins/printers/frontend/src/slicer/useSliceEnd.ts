// Tells when a slice the person asked for has ended. Used by ProjectEditor.
import { useEffect, useRef, useState } from 'react';
import type { JobView } from '../../../shared/slicer/types';

/** `isShown`: the slice is one of what is shown, so its end is told; `onDone`: it is finished and there to be seen. */
export function useSliceEnd(job: JobView | null, isShown: boolean, onDone: () => void) {
  const [awaited, setAwaited] = useState<number | null>(null);
  /** The job that just ended, to be told to screen readers. */
  const [ended, setEnded] = useState<JobView | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!job || job.id !== awaited || (job.state !== 'done' && job.state !== 'failed')) return;
    setAwaited(null);
    if (!isShown) return;
    setEnded(job);
    if (job.state === 'done') done.current();
  }, [job, awaited, isShown]);

  const expect = (jobId: number) => {
    setEnded(null);
    setAwaited(jobId);
  };

  return { ended, expect };
}
