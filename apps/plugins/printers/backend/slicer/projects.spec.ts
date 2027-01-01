// What people keep: uploads, changes that meet each other, and what is cleaned up.
import { readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_CHOICES, type ProjectView } from '../../shared/slicer/types';
import { MAX_PREVIEW_BYTES } from '../../shared/slicer/limits';
import { request, SETUP, SlicingRig, STL } from '../testing/slicing-rig.test-utils';
import { MAX_FILES_PER_PERSON } from '../files/quota';
import type { JobResult } from './slice.service';

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

describe('slicing projects', () => {
  let slicing: SlicingRig;
  let printerId: number;
  beforeEach(async () => {
    slicing = await new SlicingRig().start();
    printerId = slicing.printerId;
  });
  afterEach(() => slicing.stop());

  const stored = (id: number) => slicing.controller.one(printerId, id, request(2));
  const files = () => readdir(slicing.rig.sliceProjects.folder);
  /** An upload that waits in the middle until `go` is called. */
  const slowly = (body: string) => {
    let go = () => undefined as void;
    const waiting = new Promise<void>((resolve) => (go = resolve));
    async function* chunks() {
      yield Buffer.from(body.slice(0, 10));
      await waiting;
      yield Buffer.from(body.slice(10));
    }
    return { body: chunks(), go: () => go() };
  };

  it('keeps what changed while a model was on its way', async () => {
    const project = await slicing.createProject();
    const { body, go } = slowly(STL);
    const adding = slicing.controller.addModel(printerId, project.id, 'more.stl', request(2, body));
    const moved = { ...project.objects[0], x: 40, y: 40, rotation: [0, 0, 1, 0] as [number, number, number, number] };
    const choices = { ...project.choices, supports: true };
    await slicing.controller.update(printerId, project.id, { name: 'New', objects: [moved], choices }, request(2));
    go();
    const added = await adding;
    expect(added).toMatchObject({ name: 'New', choices: { supports: true }, objects: [{ x: 40, y: 40 }, {}] });
    await expect(stored(project.id)).resolves.toMatchObject({ objects: added.objects, meshes: added.meshes });
    // In the free middle, not beside where the first one stood.
    expect(added.objects[1]).toMatchObject({ x: 100, y: 100 });
  });

  it.each([
    { quality: 'standard' },
    { ...DEFAULT_CHOICES, advanced: null },
    { ...DEFAULT_CHOICES, filaments: [1] },
    'fine',
  ])('refuses settings that are none: %j', async (choices) => {
    const project = await slicing.createProject();
    const update = slicing.controller.update(printerId, project.id, { choices: choices as never }, request(2));
    await expect(update).rejects.toMatchObject({ code: 'invalid_project' });
  });

  it('changes only what a request names', async () => {
    const project = await slicing.createProject();
    const [named, moved] = await Promise.all([
      slicing.controller.update(printerId, project.id, { name: 'New' }, request(2)),
      slicing.controller.update(printerId, project.id, { objects: [{ ...project.objects[0], x: 50 }] }, request(2)),
    ]);
    expect([named.id, moved.id]).toEqual([project.id, project.id]);
    await expect(stored(project.id)).resolves.toMatchObject({ name: 'New', objects: [{ x: 50 }] });
  });

  /** Another printer with the same setup. */
  const second = async () => {
    const { id } = await slicing.rig.addPrinter('second.local', 2);
    slicing.rig.host.starters.set(2, new Set([2, 3]));
    await slicing.rig.slicerProfiles.save((await slicing.rig.store.get(id)) as never, { setup: SETUP });
    return id;
  };
  const save = (printer: number, id: number, body: object) =>
    slicing.controller.api.update(id, String(printer), body, request(2));

  it('refuses a change that starts from what another tab has replaced', async () => {
    const project = await slicing.createProject();
    const from = project.revision;
    await save(printerId, project.id, { choices: { ...project.choices, strength: 'strong' }, revision: from });
    const stale = { choices: { ...project.choices, supports: true }, revision: from };
    await expect(save(printerId, project.id, stale)).rejects.toMatchObject({ code: 'project_changed' });
    await expect(save(await second(), project.id, stale)).rejects.toMatchObject({ code: 'project_changed' });
    await expect(save(printerId, project.id, { ...stale, revision: undefined })).rejects.toMatchObject({
      code: 'project_changed',
    });
    await expect(stored(project.id)).resolves.toMatchObject({ choices: { strength: 'strong', supports: false } });
  });

  it("keeps each printer's own part apart from the others'", async () => {
    const project = await slicing.createProject();
    const other = await second();
    const there = await slicing.controller.one(other, project.id, request(2));
    const moved = (x: number) => [{ ...project.objects[0], x }];
    const own = await save(printerId, project.id, { objects: moved(60), revision: project.revision });
    // Nothing is stored for the other printer yet, and what all printers share is as it was.
    await save(other, project.id, { objects: moved(70), revision: there.revision });
    await expect(save(printerId, project.id, { objects: moved(80), revision: own.revision })).resolves.toBeDefined();
    const late = save(printerId, project.id, { objects: moved(90), revision: own.revision });
    await expect(late).rejects.toMatchObject({ code: 'project_changed' });
    await expect(stored(project.id)).resolves.toMatchObject({ objects: [{ x: 80 }] });
  });

  it('lets a change on one printer refuse nothing on a printer nothing is stored for', async () => {
    const project = await slicing.createProject();
    const other = await second();
    slicing.rig.host.resources.add(3);
    const third = (await slicing.rig.addPrinter('third.local', 3)).id;
    slicing.rig.host.starters.set(3, new Set([2]));
    await slicing.rig.slicerProfiles.save((await slicing.rig.store.get(third)) as never, { setup: SETUP });
    await slicing.slice(project.id);
    const there = await slicing.controller.one(other, project.id, request(2));
    // The plate used last is where a printer without one takes its places from.
    const from = (await slicing.controller.one(third, project.id, request(2))).revision;
    await save(third, project.id, { objects: [{ ...project.objects[0], x: 60 }], revision: from });
    let seen: unknown;
    await slicing.controller.job(other, project.id, request(2), { json: (value) => (seen = value) });
    expect(seen).toMatchObject({ revision: there.revision });
    await expect(slicing.controller.slice(other, project.id, there, request(2))).resolves.toBeDefined();
    // Sliced for, it has a plate of its own: what was seen before that no longer is what is stored.
    const late = save(other, project.id, { objects: [{ ...project.objects[0], x: 90 }], revision: there.revision });
    await expect(late).rejects.toMatchObject({ code: 'project_changed' });
  });

  it('takes a change again whose first answer never arrived, but not over a later one of another tab', async () => {
    const project = await slicing.createProject();
    const at = (x: number) => ({ objects: [{ ...project.objects[0], x }], choices: project.choices });
    const lost = { ...at(60), revision: project.revision, writeId: 'w1' };
    await save(printerId, project.id, lost);
    const retry = { ...at(70), revision: project.revision, writeId: 'w2', unanswered: ['w1'] };
    const saved = await save(printerId, project.id, retry);
    expect(saved).toMatchObject({ objects: [{ x: 70 }] });
    await save(printerId, project.id, { ...at(80), revision: saved.revision, writeId: 'other' });
    const late = { ...at(90), revision: project.revision, writeId: 'w3', unanswered: ['w1', 'w2'] };
    await expect(save(printerId, project.id, late)).rejects.toMatchObject({ code: 'project_changed' });
  });

  it('marks what a change on its way would replace, so that it replaces nothing when it arrives late', async () => {
    const project = await slicing.createProject();
    const other = await second();
    const at = (x: number) => [{ ...project.objects[0], x }];
    const stored = await save(printerId, project.id, { objects: at(60), revision: project.revision });
    const there = await slicing.controller.one(other, project.id, request(2));
    const from = { objects: stored.objects, choices: stored.choices, revision: stored.revision };
    const supports = { ...stored.choices, supports: true };
    // The undoing of each arrives first and changes nothing.
    await save(printerId, project.id, { ...from, writeId: 'back', unanswered: ['moved'], differs: ['printer'] });
    const moved = save(printerId, project.id, { ...from, objects: at(70), writeId: 'moved' });
    await expect(moved).rejects.toMatchObject({ code: 'project_changed' });
    // What only this printer keeps refuses nothing that all printers share.
    const choices = { ...there.choices, strength: 'strong' as const };
    const theirs = await save(other, project.id, { choices, revision: there.revision });
    const now = await slicing.controller.one(printerId, project.id, request(2));
    const base = { objects: now.objects, choices: now.choices, revision: now.revision };
    await save(printerId, project.id, { ...base, writeId: 'off', unanswered: ['on'], differs: ['common'] });
    const on = save(printerId, project.id, { ...base, choices: { ...supports, strength: 'strong' }, writeId: 'on' });
    await expect(on).rejects.toMatchObject({ code: 'project_changed' });
    await expect(save(other, project.id, { choices, revision: theirs.revision })).rejects.toMatchObject({
      code: 'project_changed',
    });
  });

  it('brings no revision back when a change is undone', async () => {
    const project = await slicing.createProject();
    const other = await second();
    const strength = (value: 'normal' | 'strong', revision: string) =>
      save(printerId, project.id, { choices: { ...project.choices, strength: value }, revision });
    const strong = await strength('strong', project.revision);
    const normal = await strength('normal', strong.revision);
    expect(normal.revision).not.toBe(project.revision);
    await expect(strength('strong', project.revision)).rejects.toMatchObject({ code: 'project_changed' });
    // The same for what a printer keeps of its own.
    const moved = (x: number, revision: string) =>
      save(printerId, project.id, { objects: [{ ...project.objects[0], x }], revision });
    const there = await moved(60, normal.revision);
    const back = await moved(project.objects[0].x, there.revision);
    await expect(moved(70, normal.revision)).rejects.toMatchObject({ code: 'project_changed' });
    // And what only one printer keeps refuses nothing on another one.
    const elsewhere = await slicing.controller.one(other, project.id, request(2));
    await moved(80, back.revision);
    const choices = { ...elsewhere.choices, supports: true };
    await expect(save(other, project.id, { choices, revision: elsewhere.revision })).resolves.toBeDefined();
  });

  it('names behind an added model what its sender had not seen', async () => {
    const project = await slicing.createProject();
    const add = (write: string, seen: string | null) =>
      slicing.controller.api.addModel(
        project.id,
        'more.stl',
        String(printerId),
        write,
        seen ?? undefined,
        undefined,
        request(2, STL),
      );
    const first = await add('u1', project.writes.common);
    expect(first.writes).toEqual({ common: 'u1', printer: 'u1' });
    const choices = { ...first.choices, supports: true };
    await save(printerId, project.id, { choices, revision: first.revision, writeId: 'w1' });
    await expect(add('u2', 'u1')).resolves.toMatchObject({ writes: { common: 'u2:w1' } });
  });

  it('answers an added model with the file as it was when the model joined it', async () => {
    const project = await slicing.createProject();
    const adding = slicing.rig.sliceProjects.addModel.bind(slicing.rig.sliceProjects);
    // Another tab moves the first object right after the model was added.
    jest.spyOn(slicing.rig.sliceProjects, 'addModel').mockImplementationOnce(async (...args) => {
      const answer = await adding(...args);
      const now = await stored(project.id);
      const objects = now.objects.map((object, index) => (index ? object : { ...object, x: 55 }));
      await save(printerId, project.id, { objects, revision: now.revision });
      return answer;
    });
    const added = await slicing.controller.addModel(printerId, project.id, 'more.stl', request(2, STL));
    expect(added.objects[0].x).toBe(project.objects[0].x);
    const stale = save(printerId, project.id, { objects: added.objects, revision: added.revision });
    await expect(stale).rejects.toMatchObject({ code: 'project_changed' });
  });

  it('leaves what another tab stored while a slice was asked for', async () => {
    const project = await slicing.createProject();
    const plan = slicing.rig.slicing.plan.bind(slicing.rig.slicing);
    jest.spyOn(slicing.rig.slicing, 'plan').mockImplementationOnce(async (...args) => {
      const objects = [{ ...project.objects[0], x: 55 }];
      await save(printerId, project.id, { objects, revision: project.revision });
      return plan(...args);
    });
    await slicing.controller.slice(printerId, project.id, project, request(2));
    await expect(stored(project.id)).resolves.toMatchObject({ objects: [{ x: 55 }] });
  });

  it('queues a slice for what is stored, also what another printer changed while it was asked for', async () => {
    const project = await slicing.createProject();
    const other = await second();
    const there = await slicing.controller.one(other, project.id, request(2));
    const plan = slicing.rig.slicing.plan.bind(slicing.rig.slicing);
    jest.spyOn(slicing.rig.slicing, 'plan').mockImplementationOnce(async (...args) => {
      const choices = { ...there.choices, supports: true };
      await save(other, project.id, { choices, revision: there.revision });
      return plan(...args);
    });
    const enqueue = jest.spyOn(slicing.rig.sliceQueue, 'enqueue');
    await slicing.controller.slice(printerId, project.id, project, request(2));
    const sliced = await slicing.rig.slicing.prepare({ projectId: project.id, printerId, advanced: true });
    expect(enqueue.mock.calls[0][0].input).toBe(sliced.input);
  });

  it('leaves the objects where a printer without a stored plate shows them', async () => {
    const project = await slicing.createProject();
    const added = await slicing.controller.addModel(printerId, project.id, 'more.stl', request(2, STL));
    const [first, second] = added.objects;
    expect(first).toEqual(project.objects[0]);
    expect([second.x, second.y]).not.toEqual([first.x, first.y]);
  });

  it('forgets the models no object uses any more when another one is added', async () => {
    const project = await slicing.createProject();
    await slicing.controller.update(printerId, project.id, { objects: [] }, request(2));
    const added = await slicing.controller.addModel(printerId, project.id, 'more.stl', request(2, STL));
    expect(added.meshes).toHaveLength(1);
    expect(added.meshes[0].id).not.toBe(project.meshes[0].id);
    // A slice may still read the old one, so its file stays for a day.
    expect(await files()).toHaveLength(2);
    const { folder } = slicing.rig.sliceProjects;
    const yesterday = new Date(Date.now() - 25 * 3_600_000);
    await utimes(join(folder, `${project.meshes[0].id}.mesh`), yesterday, yesterday);
    await slicing.rig.slicingData.sweep();
    await expect(files()).resolves.toEqual([`${added.meshes[0].id}.mesh`]);
  });

  it('lets a person without room replace a model by one that is no larger', async () => {
    const project = await slicing.createProject();
    const bytes = project.meshes[0].bytes ?? 0;
    expect(bytes).toBeGreaterThan(0);
    await slicing.rig.store.saveSettings({ retentionDays: 90, maxUploadMb: 1 });
    await slicing.rig.store.tables.files.insert({
      printerId,
      userId: 2,
      name: 'big.gcode',
      storedName: crypto.randomUUID(),
      sizeBytes: 10 * 1024 * 1024 - bytes,
      plates: [],
    });
    const add = () => slicing.controller.addModel(printerId, project.id, 'more.stl', request(2, STL));
    await expect(add()).rejects.toMatchObject({ code: 'too_many_files' });
    await slicing.controller.update(printerId, project.id, { objects: [] }, request(2));
    await expect(add()).resolves.toMatchObject({ meshes: [expect.anything()] });
  });

  it('keeps a file that is opened while the unused ones are deleted', async () => {
    const project = await slicing.createProject();
    slicing.rig.passes(91 * 86_400);
    const { sliceProjects, slicingData } = slicing.rig;
    const stale = sliceProjects.stale.bind(sliceProjects);
    jest.spyOn(sliceProjects, 'stale').mockImplementation(async (before) => {
      const found = await stale(before);
      await slicing.controller.one(printerId, project.id, request(2));
      return found;
    });
    await slicingData.sweep();
    await expect(slicing.controller.one(printerId, project.id, request(2))).resolves.toMatchObject({ id: project.id });
  });

  it('lets a slice that has started finish when its model is replaced', async () => {
    const project = await slicing.createProject();
    const { folder } = slicing.rig.sliceProjects;
    const old = new Date(Date.now() - 25 * 3_600_000);
    await utimes(join(folder, `${project.meshes[0].id}.mesh`), old, old);
    const prepared = await slicing.rig.slicing.prepare({ projectId: project.id, printerId, advanced: true });
    await slicing.controller.update(printerId, project.id, { objects: [] }, request(2));
    await slicing.controller.addModel(printerId, project.id, 'more.stl', request(2, STL));
    await slicing.rig.slicingData.sweep();
    const run = slicing.rig.slicing.run(prepared, new AbortController().signal);
    await expect(run).resolves.toMatchObject({ extension: '.gcode' });
  });

  it('checks a change against the models the file has by then', async () => {
    const project = await slicing.createProject();
    await slicing.controller.update(printerId, project.id, { objects: [] }, request(2));
    await slicing.controller.addModel(printerId, project.id, 'more.stl', request(2, STL));
    const late = slicing.controller.update(printerId, project.id, { objects: project.objects }, request(2));
    await expect(late).rejects.toMatchObject({ code: 'invalid_project' });
  });

  it('keeps a deleted model its person may still put back', async () => {
    const project = await slicing.createProject();
    await slicing.controller.update(printerId, project.id, { objects: [] }, request(2));
    const keep = project.meshes[0].id;
    await slicing.controller.addModel(printerId, project.id, 'more.stl', request(2, STL), keep);
    const back = slicing.controller.update(printerId, project.id, { objects: project.objects }, request(2));
    await expect(back).resolves.toMatchObject({ objects: [{ meshId: keep }] });
  });

  it('leaves no files behind when an upload cannot be kept', async () => {
    const project = await slicing.createProject();
    const full = Array.from({ length: 64 }, (_, index) => ({ ...project.objects[0], id: `copy-${index}` }));
    await slicing.controller.update(printerId, project.id, { objects: full }, request(2));
    const add = (body: string | AsyncIterable<Buffer>) =>
      slicing.controller.addModel(printerId, project.id, 'more.stl', request(2, body));
    await expect(add(STL)).rejects.toMatchObject({ code: 'invalid_project' });
    await expect(add('solid t\n')).rejects.toMatchObject({ code: 'model_empty' });

    const { body, go } = slowly(STL);
    const adding = add(body);
    await slicing.controller.remove(printerId, project.id, request(2));
    go();
    await expect(adding).rejects.toMatchObject({ code: 'project_missing' });
    await expect(files()).resolves.toEqual([]);
  });

  it('takes one upload of a person at a time, and no more files than allowed', async () => {
    const { body, go } = slowly(STL);
    const first = slicing.controller.create(printerId, 'a.stl', request(2, body));
    await new Promise((resolve) => setTimeout(resolve, 20));
    await expect(slicing.createProject()).rejects.toMatchObject({ code: 'upload_running' });
    await expect(slicing.createProject(3)).resolves.toBeDefined();

    const { sliceProjects } = slicing.rig.store.tables;
    const row = { userId: 2, name: 'x', meshes: [], objects: [], choices: {}, lastUsedAt: new Date() };
    await sliceProjects.insertMany(Array.from({ length: MAX_FILES_PER_PERSON }, () => row));
    go();
    await expect(first).rejects.toMatchObject({ code: 'too_many_files' });
    await expect(slicing.createProject()).rejects.toMatchObject({ code: 'too_many_files' });
    await expect(files()).resolves.toHaveLength(1);
  });

  it('stores names without characters a database refuses', async () => {
    const project = await slicing.createProject(2, 'a\u0000b\ud83d.stl');
    expect(project.name).toBe('ab');
    const patch = { name: `${'x'.repeat(199)}\u{1f600}`, objects: [{ ...project.objects[0], name: '\u0000' }] };
    const changed = await slicing.controller.update(printerId, project.id, patch, request(2));
    expect(changed.name).toBe('x'.repeat(199));
    expect(changed.objects[0].name).toBe(project.meshes[0].name);
  });

  it('removes files that belong to nothing, once they are a day old', async () => {
    const project = await slicing.createProject();
    const job = await slicing.slice(project.id);
    const { folder } = slicing.rig.sliceProjects;
    const id = '00000000-0000-4000-8000-000000000000';
    const strays = [`${id}.part`, `${id}.mesh`, `${id}.path-low`];
    for (const name of [...strays, 'notes.txt', `${id}.new`]) await writeFile(join(folder, name), 'x');
    const yesterday = new Date(Date.now() - 25 * 3_600_000);
    const mine = [
      `${project.meshes[0].id}.mesh`,
      // The sliced file itself is kept with the other files.
      ...['path', 'path-low'].map((kind) => `${(job.result as JobResult).artifact}.${kind}`),
    ];
    for (const name of await files()) if (name !== strays[2]) await utimes(join(folder, name), yesterday, yesterday);
    await slicing.rig.slicingData.sweep();
    expect((await files()).sort()).toEqual([...mine, 'notes.txt', `${id}.new`, strays[2]].sort());
  });

  it.each([
    [null, true],
    [365, true],
    [30, false],
  ])('keeps a project that was unused for 200 days with a retention of %s days: %s', async (retentionDays, kept) => {
    await slicing.rig.slicerSettings.save({ retentionDays });
    const project = await slicing.createProject();
    slicing.rig.passes(200 * 86_400);
    await slicing.rig.slicingData.sweep();
    const left = (await slicing.controller.list(printerId, request(2))).map((item) => item.id);
    expect(left).toEqual(kept ? [project.id] : []);
  });

  describe('a result', () => {
    let project: ProjectView;
    let jobId: number;
    beforeEach(async () => {
      project = await slicing.createProject();
      jobId = (await slicing.slice(project.id)).id;
    });
    const toolpath = (detail?: string) => {
      const response = {
        headers: {} as Record<string, string>,
        setHeader(name: string, value: string) {
          this.headers[name] = value;
        },
      };
      const answer = slicing.controller.toolpath(printerId, project.id, jobId, detail, request(2), response);
      return answer.then((file) => ({ file, headers: response.headers }));
    };

    it('is kept without its picture when that is too large', async () => {
      const large = Buffer.concat([PNG, Buffer.alloc(MAX_PREVIEW_BYTES)]);
      const shown = await slicing.controller.one(printerId, project.id, request(2));
      await slicing.controller.api.slice(project.id, String(printerId), shown.revision, request(2, large));
      await slicing.finish(project.id);
      const file = await slicing.result(project.id);
      await expect(slicing.rig.files.preview(file, 1)).resolves.toBeNull();
    });

    it('is told as outdated, not as a fault of the server, when its layers are gone', async () => {
      await rm(slicing.rig.sliceProjects.folder, { recursive: true });
      await expect(toolpath()).rejects.toMatchObject({ code: 'job_outdated' });
    });

    it('is drawn from a file the browser may keep', async () => {
      const { file, headers } = await toolpath('low');
      expect(headers).toMatchObject({ 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      const chunks: Buffer[] = [];
      for await (const chunk of file.getStream()) chunks.push(chunk as Buffer);
      expect(Buffer.concat(chunks).toString('latin1')).toContain('"segments":');
    });
  });
});
