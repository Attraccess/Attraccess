// Who reaches what on the slicer's routes.
import { METHOD_METADATA } from '@nestjs/common/constants';
import type { ProjectView } from '../../shared/slicer/types';
import { request, SlicingRig, STL } from '../testing/slicing-rig.test-utils';
import { MANAGE_PRINTERS } from '../permissions';
import { SlicerAdminController } from './slicer-admin.controller';
import { SlicerController } from './slicer.controller';

const response = { json: () => undefined, setHeader: () => undefined };

describe('the routes of a project', () => {
  let slicing: SlicingRig;
  let project: ProjectView;
  let jobId: number;
  beforeEach(async () => {
    slicing = await new SlicingRig().start();
    project = await slicing.createProject();
    jobId = (await slicing.slice(project.id)).id;
  });
  afterEach(() => slicing.stop());

  /** Every route below `/projects/:projectId`, called as this person for this printer. */
  const routes: Record<string, (userId: number, printerId: number) => Promise<unknown>> = {
    view: (user, printer) => slicing.controller.one(printer, project.id, request(user)),
    update: (user, printer) => slicing.controller.update(printer, project.id, { name: 'x' }, request(user)),
    addModel: (user, printer) => slicing.controller.addModel(printer, project.id, 'a.stl', request(user, STL)),
    mesh: (user, printer) =>
      slicing.controller.mesh(printer, project.id, project.meshes[0].id, request(user), response),
    slice: (user, printer) => slicing.controller.slice(printer, project.id, {}, request(user)),
    job: (user, printer) => slicing.controller.job(printer, project.id, request(user), response),
    cancel: (user, printer) => slicing.controller.cancel(printer, project.id, jobId, request(user)),
    toolpath: (user, printer) =>
      slicing.controller.toolpath(printer, project.id, jobId, undefined, request(user), response),
    remove: (user, printer) => slicing.controller.remove(printer, project.id, request(user)),
  };

  it('are all covered here', () => {
    const handlers = Object.getOwnPropertyNames(SlicerController.prototype).filter((name) =>
      Reflect.hasMetadata(METHOD_METADATA, Reflect.get(SlicerController.prototype, name) as object),
    );
    // The routes of the slicer page that are not about one file on one printer are covered in library.spec.ts.
    const page = ['overview', 'list', 'create', 'head', 'printers', 'upload', 'sliced', 'setPrinters', 'removeSliced'];
    expect(handlers.sort()).toEqual([...Object.keys(routes), 'context', 'profiles', ...page].sort());
  });

  /** What is common to all printers: the owner and managers of the printers. */
  const common = ['mesh', 'remove'];
  const onPrinter = Object.keys(routes).filter((name) => !common.includes(name));

  it.each(common)('%s: only for the owner of the file and managers', async (name) => {
    await expect(routes[name](3, slicing.printerId)).rejects.toMatchObject({ code: 'project_missing' });
    await expect(routes[name](name === 'remove' ? 1 : 2, slicing.printerId)).resolves.not.toThrow();
  });

  it.each(onPrinter)('%s: also needs the right to slice on the printer', async (name) => {
    const call = routes[name];
    await expect(call(3, slicing.printerId)).rejects.toMatchObject({ code: 'project_missing' });
    slicing.rig.host.starters.set(1, new Set([3]));
    await expect(call(2, slicing.printerId)).rejects.toMatchObject({ code: 'slicing_disabled' });
    slicing.rig.host.starters.set(1, new Set([2, 3]));
    slicing.rig.host.hidden.add(1);
    await expect(call(2, slicing.printerId)).rejects.toBeDefined();
    slicing.rig.host.hidden.clear();
    await expect(call(2, slicing.printerId)).resolves.not.toThrow();
  });

  it('refuses a printer the owner may not use', async () => {
    const other = await slicing.rig.addPrinter('other.local', 2);
    slicing.rig.host.starters.set(2, new Set([3]));
    await expect(routes['view'](2, other.id)).rejects.toMatchObject({ code: 'slicing_disabled' });
  });
});

it('keeps the slicer settings and profiles to people who manage printers', () => {
  const metadata = Reflect.getMetadataKeys(SlicerAdminController).map((key) =>
    JSON.stringify(Reflect.getMetadata(key, SlicerAdminController)),
  );
  expect(metadata.some((value) => value?.includes(MANAGE_PRINTERS))).toBe(true);
});
