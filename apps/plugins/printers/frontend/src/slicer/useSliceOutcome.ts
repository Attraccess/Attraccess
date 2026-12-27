// Brings the end of a slice the person asked for into view: on a phone it is far above the button. Used by
// ProjectEditor.
import { useEffect, useRef, useState } from 'react';
import type { JobView } from '../../../shared/slicer/types';

/** `isShown`: the slice is one of what is shown, so its end is told. */
export function useSliceOutcome(job: JobView | null, isShown: boolean) {
  const target = useRef<HTMLDivElement>(null);
  const [awaited, setAwaited] = useState<number | null>(null);
  /** The job that just ended, to be told to screen readers. */
  const [ended, setEnded] = useState<JobView | null>(null);

  useEffect(() => {
    if (!job || job.id !== awaited || (job.state !== 'done' && job.state !== 'failed')) return;
    setAwaited(null);
    if (!isShown) return;
    setEnded(job);
    target.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [job, awaited, isShown]);

  const expect = (jobId: number) => {
    setEnded(null);
    setAwaited(jobId);
  };

  return { target, ended, expect };
}
