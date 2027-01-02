// The plate and choices being edited, saved to the file a moment after the last change. Used by ProjectEditor.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { canonical, isUnstored } from '../../../shared/slicer/revision';
import type { PlateObject, ProjectView, SliceChoices } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { randomId } from '../shared/randomId';
import { isSameDraft, meshesOf, NO_HISTORY, record, stepBack, stepForward } from './draftHistory';
import { differingParts, isOwnState, mayPass, named } from './ownChanges';
import { keepProject, trackSave } from './projectCache';
import { addModel, fetchFileOn, saveFile } from './slicerApi';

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

/** A model sent without an answer. */
interface SentModel {
  id: string;
  file: File;
  /** The objects it brought, once found. It is kept then until its file is chosen again. */
  brought?: PlateObject[];
}

const isMissing = (model: SentModel) => !model.brought;

const isSameFile = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
const isChangedElsewhere = (failure: unknown) =>
  failure instanceof PrintersApiError && failure.code === 'project_changed';

export function useDraft(project: ProjectView) {
  const { language } = usePrinterTranslations();
  const client = useQueryClient();
  const { printerId, id } = project;
  const [draft, setDraft] = useState<Draft>({ objects: project.objects, choices: project.choices });
  const [saved, setSaved] = useState<Saved>({ draft, revision: project.revision });
  /** The models of the file, which uploads add to. */
  const [meshInfos, setMeshInfos] = useState(project.meshes);
  const meshIds = useRef(new Set(project.meshes.map((mesh) => mesh.id)));
  /** Why the last change is not saved. */
  const [failure, setFailure] = useState<unknown>(null);
  const latest = useRef(draft);
  /** What was done since the file was opened here, to take it back. */
  const history = useRef(NO_HISTORY);
  const dirty = useRef(false);
  /** What the server has as far as this editor knows: every save starts from its revision. */
  const base = useRef<Pick<ProjectView, 'revision' | 'writes'>>(project);
  /** The saves sent without an answer since the last one that got one: the server may have any of them. */
  const unsure = useRef<{ id: string; content: string; draft: Draft }[]>([]);
  const lost = useRef<SentModel[]>([]);
  /** The server may have something of this editor's, and the file could not be read since. */
  const mustLook = useRef(false);
  /** The last save or upload, with the revision the project has since. */
  const saving = useRef(Promise.resolve(project.revision));
  const inFlight = useRef(0);
  /** How often the file was loaded anew: a save asked for before that is not sent after it. */
  const loads = useRef(0);
  const uploads = useRef(0);
  const [isUploading, setUploading] = useState(false);
  /** Set while the server may hold something of this editor's that it has not heard of. */
  const [isAwaiting, setAwaiting] = useState(false);
  const settle = useCallback(
    () => setAwaiting(inFlight.current > 0 || uploads.current > 0 || mustLook.current || unsure.current.length > 0),
    [],
  );
  const failures = useRef(0);
  /** Set when a failed save should be tried again; a new object each time, so the next wait starts. */
  const [retry, setRetry] = useState<{ after: number } | null>(null);

  const unsaved = useCallback(() => dirty.current || inFlight.current > 0, []);

  /** The request that saves `content`, noted as sent without an answer until one comes. */
  const patchOf = useCallback((content: Draft) => {
    const sent = canonical([content.objects, content.choices]);
    const before = unsure.current;
    // Sent again unchanged, it is the same write; not after another one, which names it and would replace it.
    const again = before.at(-1)?.content === sent ? before.at(-1) : undefined;
    const writeId = again?.id ?? randomId();
    if (!again) unsure.current = [...before, { id: writeId, content: sent, draft: content }];
    const unanswered = named(before.map((item) => item.id));
    const differs = differingParts(
      before.map((item) => item.draft),
      content,
    );
    return { patch: { ...content, revision: base.current.revision, writeId, unanswered, differs }, before };
  }, []);

  const keep = useCallback(
    (kept: Draft, view: ProjectView) => {
      base.current = view;
      unsure.current = [];
      setSaved({ draft: kept, revision: view.revision });
      keepProject(client, view);
    },
    [client],
  );

  const show = useCallback((next: Draft) => {
    latest.current = next;
    dirty.current = true;
    setDraft(next);
  }, []);

  /**
   * `step`: changes with the same name in a row are taken back together, as those of one drag; without one each is a
   * step of its own, and null is none.
   */
  const change = useCallback(
    (patch: (current: Draft) => Partial<Draft>, step?: string | null) => {
      const next = { ...latest.current, ...patch(latest.current) };
      // The same number typed again is no step, and what was taken back can still be done again.
      if (isSameDraft(next, latest.current)) return;
      if (step !== null) history.current = record(history.current, latest.current, step);
      show(next);
    },
    [show],
  );

  /** `fit` makes of the draft of a step what can be saved now. */
  const undo = useCallback(
    (fit: (next: Draft, now: Draft) => Draft) => {
      const back = stepBack(history.current, latest.current);
      if (!back) return;
      history.current = back.history;
      show(fit(back.draft, latest.current));
    },
    [show],
  );

  const redo = useCallback(
    (fit: (next: Draft, now: Draft) => Draft) => {
      const forward = stepForward(history.current, latest.current);
      if (!forward) return;
      history.current = forward.history;
      show(fit(forward.draft, latest.current));
    },
    [show],
  );

  const learn = useCallback((meshes: ProjectView['meshes']) => {
    meshes.forEach((mesh) => meshIds.current.add(mesh.id));
    setMeshInfos(meshes);
  }, []);

  /** Puts the models the server took in on the plate; `revision` and `writes` are the file's with them. */
  const adopt = useCallback(
    ({ meshes, revision, writes }: ProjectView, added: PlateObject[]) => {
      learn(meshes);
      base.current = { revision, writes };
      change((current) => ({ objects: [...current.objects, ...added] }));
      setSaved((current) => ({ ...current, revision }));
      keepProject(client, { id, printerId, meshes, revision, writes });
    },
    [learn, change, client, id, printerId],
  );

  /**
   * Reads what the server has after requests without an answer. When that is nothing but what this editor saw and sent,
   * later saves start from it, and the models that were not on the plate yet are put there and returned. Null: it was
   * changed elsewhere, or there is nothing to ask about.
   */
  const rebase = useCallback(async (): Promise<PlateObject[] | null> => {
    const sent = lost.current.filter(isMissing);
    // Until the file was read: asked again then, also when nothing else is to be saved.
    mustLook.current = unsure.current.length > 0 || sent.length > 0;
    if (!mustLook.current) return null;
    const view = await fetchFileOn(id, printerId);
    mustLook.current = false;
    const saves = unsure.current.map((item) => item.id);
    if (
      !isOwnState(
        view,
        base.current,
        saves,
        sent.map((model) => model.id),
      )
    )
      return null;
    const added = view.objects.filter((object) => !meshIds.current.has(object.meshId));
    const found = view.writes.common?.split(':') ?? [];
    for (const model of sent) if (found.includes(model.id)) model.brought = added;
    base.current = view;
    if (added.length > 0) adopt(view, added);
    return added;
  }, [adopt, id, printerId]);

  const send = useCallback(async () => {
    const sent = latest.current;
    const { patch, before } = patchOf(sent);
    try {
      return { sent, view: await saveFile(id, printerId, patch) };
    } catch (reason) {
      // A refusal says it was not stored; without an answer it may have been.
      if (!mayPass(reason)) unsure.current = before;
      throw reason;
    }
  }, [patchOf, id, printerId]);

  /**
   * Saves what is not saved yet and tells the revision then; rejects when that fails. `store`: a printer with nothing
   * stored shows what was taken from another one, and is given what is shown first. `look`: a model sent without an
   * answer is looked for again.
   */
  const flush = useCallback(
    ({ store = false, look = false } = {}): Promise<string> => {
      const isDue = dirty.current || (store && isUnstored(base.current.revision));
      const isLooking = mustLook.current || (look && lost.current.some(isMissing) && uploads.current === 0);
      if (!isDue && !isLooking) return saving.current;
      dirty.current = false;
      inFlight.current += 1;
      settle();
      const load = loads.current;
      let isSending = isDue;
      // One after the other, so an older change never overwrites a newer one.
      saving.current = saving.current
        .catch(() => undefined)
        .then(async () => {
          // Loaded anew since: what was asked for is given up.
          if (load !== loads.current) return null;
          // The save before this one may have failed since: this one takes its change along then.
          isSending ||= dirty.current;
          if (isLooking) await rebase();
          // A model found by looking is on the plate now.
          isSending ||= dirty.current;
          if (!isSending) return null;
          dirty.current = false;
          try {
            return await send();
          } catch (reason) {
            // Refused, perhaps over a model this editor sent itself and never heard of.
            if (!isChangedElsewhere(reason) || !(await rebase())) throw reason;
            return send();
          }
        })
        .then(
          (done) => {
            inFlight.current -= 1;
            failures.current = 0;
            setRetry(null);
            if (done) {
              setFailure(null);
              keep(done.sent, done.view);
            }
            settle();
            return base.current.revision;
          },
          (reason) => {
            inFlight.current -= 1;
            settle();
            if (isSending) dirty.current = true;
            // The next save is on its way already, with all there is.
            if (inFlight.current > 0) throw reason;
            const after = RETRY_AFTER_MS[Math.min(failures.current, RETRY_AFTER_MS.length - 1)];
            // A refusal is an answer: the next one without any starts the waiting from the front.
            failures.current = mayPass(reason) ? failures.current + 1 : 0;
            setRetry(mayPass(reason) ? { after } : null);
            if (isSending) setFailure(reason);
            throw reason;
          },
        );
      trackSave(id, saving.current);
      return saving.current;
    },
    [send, rebase, keep, settle, id],
  );

  /**
   * Takes over the file as the server has it, in place of everything here, also of what is changed while it is read. One
   * link in the chain of saves, so nothing is on its way by then and what is asked for later follows it.
   */
  const reload = useCallback((): Promise<ProjectView> => {
    const loaded = saving.current
      .catch(() => undefined)
      .then(async () => {
        const view = await fetchFileOn(id, printerId);
        loads.current += 1;
        dirty.current = false;
        failures.current = 0;
        unsure.current = [];
        lost.current = [];
        mustLook.current = false;
        setRetry(null);
        setFailure(null);
        learn(view.meshes);
        latest.current = { objects: view.objects, choices: view.choices };
        history.current = NO_HISTORY;
        setDraft(latest.current);
        keep(latest.current, view);
        settle();
        return view;
      });
    saving.current = loaded.then(
      () => base.current.revision,
      () => base.current.revision,
    );
    trackSave(id, saving.current);
    return loaded;
  }, [learn, keep, settle, id, printerId]);

  /** Sends a model; without an answer the server is asked whether it has it all the same. */
  const deliver = useCallback(
    async (file: File): Promise<PlateObject[]> => {
      const model: SentModel = { id: randomId(), file };
      const forget = () => (lost.current = lost.current.filter((other) => other !== model));
      lost.current = [...lost.current, model];
      let view: ProjectView;
      try {
        view = await addModel(id, printerId, file, {
          write: model.id,
          seen: base.current.writes.common,
          keep: meshesOf(history.current),
        });
      } catch (reason) {
        if (!mayPass(reason)) {
          forget();
          throw reason;
        }
        mustLook.current = true;
        const arrived = await rebase().catch(() => null);
        if (arrived?.length) {
          // Nobody was told that it failed, so choosing the file again means another one.
          if (model.brought) forget();
          return arrived;
        }
        // The file could not be read either: ask again in a while.
        if (mustLook.current) setRetry({ after: RETRY_AFTER_MS[0] });
        throw reason;
      }
      const saves = unsure.current.map((item) => item.id);
      const isOwn = isOwnState(
        view,
        base.current,
        saves,
        lost.current.map((other) => other.id),
      );
      forget();
      // Changed elsewhere before the model arrived: this editor does not show that, so it takes nothing over.
      if (!isOwn) {
        setFailure(new PrintersApiError('', 409, 'project_changed'));
        return [];
      }
      const added = view.objects.filter((object) => !meshIds.current.has(object.meshId));
      adopt(view, added);
      return added;
    },
    [rebase, adopt, id, printerId],
  );

  /**
   * Adds a model on the server as one link in the chain of saves: what is changed meanwhile is saved after it, on top
   * of it. Returns the objects it brought.
   */
  const upload = useCallback(
    async (file: File): Promise<PlateObject[]> => {
      // Chosen again after an upload that was told to have failed: it may have arrived, and then is not sent twice.
      const before = lost.current.find((model) => isSameFile(model.file, file));
      await flush({ store: true, look: true });
      if (before?.brought) {
        lost.current = lost.current.filter((model) => model !== before);
        const there = before.brought.filter((object) => latest.current.objects.some(({ id }) => id === object.id));
        if (there.length > 0) return there;
      }
      uploads.current += 1;
      setUploading(true);
      settle();
      const added = saving.current
        .catch(() => undefined)
        .then(() => deliver(file))
        .finally(() => {
          uploads.current -= 1;
          setUploading(uploads.current > 0);
          settle();
        });
      saving.current = added.then(
        () => base.current.revision,
        () => base.current.revision,
      );
      trackSave(id, saving.current);
      return added;
    },
    [flush, deliver, settle, id],
  );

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
      // A model on its way is lost with the page; inside the app it arrives all the same.
      if (!unsaved() && uploads.current === 0) return;
      void flush().catch(() => undefined);
      event.preventDefault();
      event.returnValue = '';
    };
    const send = () => {
      if (!unsaved()) return;
      void saveFile(id, printerId, patchOf(latest.current).patch, { keepalive: true }).catch(() => undefined);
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
    meshInfos,
    change,
    undo,
    redo,
    canUndo: !!stepBack(history.current, draft),
    canRedo: history.current.future.length > 0,
    saved,
    reload,
    flush,
    upload,
    isUploading,
    isAwaiting,
    /** Whether something is not on the server yet; asked at the moment it matters. */
    isUnsaved: unsaved,
    /** A save was refused: the file is another one by now, and only loading it again helps. */
    isForeign,
    error: failure && !isForeign ? errorText(failure, language) : null,
    /** What is shown cannot be saved as it is: a model in it may have been removed elsewhere. */
    isUnsavable: failure instanceof PrintersApiError && failure.code === 'invalid_project',
  };
}
