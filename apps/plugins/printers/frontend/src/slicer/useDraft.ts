// The plate and choices being edited, saved to the file a moment after the last change. Used by ProjectEditor.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { revisionOf } from '../../../shared/slicer/revision';
import type { AddedModel, PlateObject, ProjectView, SliceChoices } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { keepProject, trackSave } from './projectCache';
import { saveFile } from './slicerApi';

export interface Draft {
  objects: PlateObject[];
  choices: SliceChoices;
}

/** What the server has of this editor. */
export interface Saved {
  draft: Draft;
  /** The project's revision with this draft. */
  revision: string;
}

const SAVE_AFTER_MS = 700;
/** A save that failed for want of an answer is tried again after these, the last one for good. */
const RETRY_AFTER_MS = [3_000, 10_000, 30_000];
/** How many saves without an answer are named to the server; it takes a few more. */
const MAX_UNSURE = 4;

/** A refusal stays one however often it is asked; no answer or a fault of the server may pass. */
const mayPass = (failure: unknown) => !(failure instanceof PrintersApiError) || failure.status >= 500;

export function useDraft(project: ProjectView) {
  const { language } = usePrinterTranslations();
  const client = useQueryClient();
  const { printerId, id } = project;
  const [draft, setDraft] = useState<Draft>({ objects: project.objects, choices: project.choices });
  const [saved, setSaved] = useState<Saved>({ draft, revision: project.revision });
  /** Why the last change is not saved. */
  const [failure, setFailure] = useState<unknown>(null);
  const latest = useRef(draft);
  const dirty = useRef(false);
  /** The revision of what the server has as far as this editor knows: every save starts from it. */
  const base = useRef(project.revision);
  /** Revisions of saves sent without an answer: the server may have them all the same. */
  const unsure = useRef<string[]>([]);
  /** The last save or upload, with the revision the project has since. */
  const saving = useRef(Promise.resolve(project.revision));
  const inFlight = useRef(0);
  const uploads = useRef(0);
  const [isUploading, setUploading] = useState(false);
  const failures = useRef(0);
  /** Set when a failed save should be tried again; a new object each time, so the next wait starts. */
  const [retry, setRetry] = useState<{ after: number } | null>(null);

  const unsaved = useCallback(() => dirty.current || inFlight.current > 0, []);

  const patchOf = useCallback(
    (content: Draft) => ({ ...content, revision: base.current, maybe: [...unsure.current] }),
    [],
  );

  const keep = useCallback(
    (kept: Draft, view: ProjectView) => {
      base.current = view.revision;
      unsure.current = [];
      setSaved({ draft: kept, revision: view.revision });
      keepProject(client, view);
    },
    [client],
  );

  /** Saves what is not saved yet and tells the revision then; rejects when that fails. */
  const flush = useCallback((): Promise<string> => {
    if (!dirty.current) return saving.current;
    dirty.current = false;
    inFlight.current += 1;
    // One after the other, so an older change never overwrites a newer one.
    saving.current = saving.current
      .catch(() => undefined)
      .then(async () => {
        const sent = latest.current;
        const patch = patchOf(sent);
        const before = unsure.current;
        unsure.current = [...before, revisionOf(sent.objects, sent.choices)].slice(-MAX_UNSURE);
        try {
          return { sent, view: await saveFile(id, printerId, patch) };
        } catch (reason) {
          // A refusal says it was not stored; without an answer it may have been.
          if (!mayPass(reason)) unsure.current = before;
          throw reason;
        }
      })
      .then(
        ({ sent, view }) => {
          inFlight.current -= 1;
          failures.current = 0;
          setRetry(null);
          setFailure(null);
          keep(sent, view);
          return view.revision;
        },
        (reason) => {
          inFlight.current -= 1;
          // The next save is on its way already, with all there is.
          if (inFlight.current > 0) throw reason;
          dirty.current = true;
          const after = RETRY_AFTER_MS[Math.min(failures.current, RETRY_AFTER_MS.length - 1)];
          failures.current += 1;
          setRetry(mayPass(reason) ? { after } : null);
          setFailure(reason);
          throw reason;
        },
      );
    trackSave(id, saving.current);
    return saving.current;
  }, [keep, patchOf, printerId, id]);

  const change = useCallback((patch: (current: Draft) => Partial<Draft>) => {
    latest.current = { ...latest.current, ...patch(latest.current) };
    dirty.current = true;
    setDraft(latest.current);
  }, []);

  /**
   * Adds a model on the server as one link in the chain of saves: what is changed meanwhile is saved after it, on top
   * of it. `take` puts what was added into the draft, before the next save reads it.
   */
  const upload = useCallback(
    async (send: () => Promise<AddedModel>, take: (view: AddedModel) => void): Promise<void> => {
      await flush();
      uploads.current += 1;
      setUploading(true);
      const added = saving.current
        .catch(() => undefined)
        .then(send)
        .then((view) => {
          // Changed elsewhere before the model arrived: this editor does not show that, so it takes nothing over.
          if (view.before !== base.current && !unsure.current.includes(view.before))
            return setFailure(new PrintersApiError('', 409, 'project_changed'));
          base.current = view.revision;
          unsure.current = [];
          setSaved((current) => ({ ...current, revision: view.revision }));
          keepProject(client, { id, printerId, meshes: view.meshes, revision: view.revision });
          take(view);
        })
        .finally(() => {
          uploads.current -= 1;
          setUploading(uploads.current > 0);
        });
      saving.current = added.then(
        () => base.current,
        () => base.current,
      );
      trackSave(id, saving.current);
      await added;
    },
    [flush, client, id, printerId],
  );

  /** Takes over the project as it was changed elsewhere in place of `shown`; false when that was edited meanwhile. */
  const take = (view: ProjectView, shown: Draft): boolean => {
    if (latest.current !== shown || inFlight.current > 0 || uploads.current > 0) return false;
    dirty.current = false;
    setRetry(null);
    setFailure(null);
    latest.current = { objects: view.objects, choices: view.choices };
    saving.current = Promise.resolve(view.revision);
    setDraft(latest.current);
    keep(latest.current, view);
    return true;
  };

  useEffect(() => {
    if (!dirty.current) return;
    const timer = setTimeout(() => void flush().catch(() => undefined), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [draft, flush]);

  useEffect(() => {
    if (!retry) return;
    const timer = setTimeout(() => void flush().catch(() => undefined), retry.after);
    return () => clearTimeout(timer);
  }, [retry, flush]);

  // Leaving the page saves the last change.
  useEffect(
    () => () => {
      keepProject(client, { printerId, id, ...latest.current });
      void flush().catch(() => undefined);
    },
    [client, printerId, id, flush],
  );

  // Reloading or closing the tab: ask first while something is not saved, and send it with a request that outlives the
  // page in case the person leaves all the same.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!unsaved()) return;
      void flush().catch(() => undefined);
      event.preventDefault();
      event.returnValue = '';
    };
    const send = () => {
      if (unsaved()) void saveFile(id, printerId, patchOf(latest.current), { keepalive: true }).catch(() => undefined);
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', send);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', send);
    };
  }, [printerId, id, flush, unsaved, patchOf]);

  const isForeign = failure instanceof PrintersApiError && failure.code === 'project_changed';
  return {
    draft,
    change,
    saved,
    take,
    flush,
    upload,
    isUploading,
    /** Whether something is not on the server yet; asked at the moment it matters. */
    isUnsaved: unsaved,
    /** A save was refused: the file is another one by now, and only loading it again helps. */
    isForeign,
    error: failure && !isForeign ? errorText(failure, language) : null,
    /** What is shown cannot be saved as it is: a model in it may have been removed elsewhere. */
    isUnsavable: failure instanceof PrintersApiError && failure.code === 'invalid_project',
  };
}
