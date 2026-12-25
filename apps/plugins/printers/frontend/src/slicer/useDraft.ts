// The plate and choices being edited, saved to the project a moment after the last change. Used by ProjectEditor.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlateObject, ProjectView, SliceChoices } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { saveProject } from './slicerApi';

export interface Draft {
  objects: PlateObject[];
  choices: SliceChoices;
}

const SAVE_AFTER_MS = 700;

export function useDraft(project: ProjectView) {
  const { language } = usePrinterTranslations();
  const [draft, setDraft] = useState<Draft>({ objects: project.objects, choices: project.choices });
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(draft);
  const dirty = useRef(false);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  /** Saves what is not saved yet; rejects when that fails. */
  const flush = useCallback((): Promise<unknown> => {
    if (!dirty.current) return saving.current;
    dirty.current = false;
    // One after the other, so an older change never overwrites a newer one.
    saving.current = saving.current
      .catch(() => undefined)
      .then(() => saveProject(project.printerId, project.id, latest.current))
      .then(
        () => setError(null),
        (failure) => {
          dirty.current = true;
          setError(errorText(failure, language));
          throw failure;
        },
      );
    return saving.current;
  }, [project.printerId, project.id, language]);

  const change = useCallback((patch: (current: Draft) => Partial<Draft>) => {
    latest.current = { ...latest.current, ...patch(latest.current) };
    dirty.current = true;
    setDraft(latest.current);
  }, []);

  /** Takes over what the server made of the plate, after a model was added. */
  const replace = useCallback((view: ProjectView) => {
    latest.current = { objects: view.objects, choices: view.choices };
    dirty.current = false;
    setDraft(latest.current);
  }, []);

  useEffect(() => {
    if (!dirty.current) return;
    const timer = setTimeout(() => void flush().catch(() => undefined), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [draft, flush]);

  // Leaving the page saves the last change.
  useEffect(() => () => void flush().catch(() => undefined), [flush]);

  return { draft, change, replace, flush, error };
}
