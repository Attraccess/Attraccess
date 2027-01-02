// One queue for all API instances, and results that are held against what was really sliced.
import { request, SlicingRig, until } from '../testing/slicing-rig.test-utils';

describe('the queue of slices', () => {
  let one: SlicingRig;
  let two: SlicingRig;
  beforeEach(async () => {
    one = await new SlicingRig().start();
    two = await new SlicingRig({ share: one }).start();
  });
  afterEach(async () => {
    await two.stop();
    await one.stop();
  });

  const cancel = (rig: SlicingRig, projectId: number, jobId: number) =>
    rig.controller.cancel(rig.printerId, projectId, jobId, request(2));

  it('calls a slice outdated that was made from a change which was taken back since', async () => {
    one.slicer.fail = 'hang';
    const blocking = await one.createProject();
    const project = await one.createProject();
    const running = await one.controller.slice(one.printerId, blocking.id, {}, request(2));
    await until(async () => (await one.latest(blocking.id)).state === 'running');
    await one.controller.slice(one.printerId, project.id, {}, request(2));

    const change = (strength: 'normal' | 'strong') =>
      one.controller.update(one.printerId, project.id, { choices: { ...project.choices, strength } }, request(2));
    await change('strong');
    await expect(one.seen(project.id)).resolves.toMatchObject({ state: 'waiting', outdated: true });
    one.slicer.fail = null;
    await cancel(one, blocking.id, running.id);
    const job = await one.finish(project.id);
    expect(one.slicer.slices.at(-1)?.header.process.overrides).toMatchObject({ wall_loops: '4' });
    await expect(one.seen(project.id)).resolves.toMatchObject({ state: 'done', outdated: false });
    await change('normal');
    await expect(one.seen(project.id)).resolves.toMatchObject({ outdated: true });
    await expect(one.rig.files.get(await one.printer(), job.fileId as number, 2)).resolves.toMatchObject({
      outdated: 'model',
    });
  });

  it('slices nothing but the plate and choices the person sees', async () => {
    const { printerId, controller } = one;
    const project = await one.createProject();
    await expect(controller.one(printerId, project.id, request(2))).resolves.toMatchObject(project);
    const change = { choices: { ...project.choices, supports: true } };
    const changed = await controller.update(printerId, project.id, change, request(2));
    expect(changed.revision).not.toBe(project.revision);
    await expect(
      controller.slice(printerId, project.id, { revision: project.revision }, request(2)),
    ).rejects.toMatchObject({ code: 'project_changed' });
    const { revision } = changed;
    await expect(controller.slice(printerId, project.id, { revision }, request(2))).resolves.toMatchObject({
      revision,
    });
    // A new name changes nothing about the plate.
    await controller.update(printerId, project.id, { name: 'other' }, request(2));
    await expect(one.seen(project.id)).resolves.toMatchObject({ revision, outdated: false });
  });

  it('slices once, whichever instance finds the job, and both know the result', async () => {
    const project = await one.createProject();
    await one.controller.slice(one.printerId, project.id, {}, request(2));
    await Promise.all([one.rig.sliceQueue.tick(), two.rig.sliceQueue.tick()]);
    const job = await two.finish(project.id);
    expect(one.slicer.slices).toHaveLength(1);
    await expect(two.rig.files.get(await two.printer(), job.fileId as number, 2)).resolves.toMatchObject({
      outdated: null,
    });
  });

  it('keeps a long slice alive for the other instance, which can cancel it', async () => {
    one.slicer.fail = 'hang';
    const project = await one.createProject();
    const { id } = await one.controller.slice(one.printerId, project.id, {}, request(2));
    await until(() => one.slicer.slices.length === 1);
    for (let minute = 0; minute < 3; minute++) {
      one.rig.passes(50);
      await one.rig.sliceQueue.heartbeat();
      await two.rig.sliceQueue.tick();
    }
    await expect(two.latest(project.id)).resolves.toMatchObject({ state: 'running' });
    await cancel(two, project.id, id);
    await one.rig.sliceQueue.heartbeat();
    await expect(one.latest(project.id)).resolves.toMatchObject({ state: 'cancelled', slot: null });
    // The place is free again.
    one.slicer.fail = null;
    await expect(one.slice(project.id)).resolves.toMatchObject({ state: 'done' });
  });

  it('starts the next one as soon as a place is free', async () => {
    const projects = [await one.createProject(), await one.createProject(3), await one.createProject()];
    for (const [index, project] of projects.entries())
      await one.controller.slice(one.printerId, project.id, {}, request(index === 1 ? 3 : 2));
    // Nothing ticks here but the queue itself.
    await until(async () =>
      (await Promise.all(projects.map(({ id }) => one.latest(id)))).every((job) => job.state === 'done'),
    );
    expect(one.slicer.slices).toHaveLength(3);
  });

  it('waits for a slicer that serves somebody else instead of failing or asking it all the time', async () => {
    one.slicer.fail = { code: 'busy' };
    const project = await one.createProject();
    await one.controller.slice(one.printerId, project.id, {}, request(2));
    await until(() => one.slicer.slices.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(one.slicer.slices).toHaveLength(1);
    await expect(one.latest(project.id)).resolves.toMatchObject({ state: 'waiting', slot: null });
    one.slicer.fail = null;
    await expect(one.finish(project.id)).resolves.toMatchObject({ state: 'done' });
  });
});
