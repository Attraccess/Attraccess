import { useLayoutEffect } from 'react';
import { useMotionLevel } from './useMotionLevel';

/** Writes the resolved motion level to `<html data-motion>`, which the motion stylesheet and view transitions read. */
export function MotionLevelSync() {
  const { level } = useMotionLevel();
  useLayoutEffect(() => {
    document.documentElement.dataset.motion = level;
  }, [level]);
  return null;
}
