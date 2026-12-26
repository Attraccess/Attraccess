// The worker as it is shipped: bundled next to the plugin and run in a thread of its own.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { STL } from '../../testing/slicing-rig.test-utils';
import { HeavyLimitError, inWorker, runHeavy } from './run';
import type { HeavyInput } from './tasks';

const PLUGIN = resolve(__dirname, '../../..');
const LIMITS = { maxTriangles: 1_000_000, maxUnpackedBytes: 512 * 1024 * 1024 };

describe('the worker for heavy tasks', () => {
  let folder: string;
  let file: string;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'slicer-worker-'));
    file = join(folder, 'dist', 'slicer-worker.js');
    execFileSync(process.execPath, [
      resolve(PLUGIN, '../scripts/esbuild-backend.mjs'),
      ...['--tsconfig', join(PLUGIN, 'tsconfig.spec.json')],
      ...['--entry', resolve(__dirname, 'worker.ts'), '--outfile', file],
    ]);
  }, 60_000);
  afterAll(() => rm(folder, { recursive: true, force: true }));

  const parse = async (data: string, name = 'model.stl'): Promise<HeavyInput<'parse'>> => {
    const meshes = join(folder, 'meshes');
    await mkdir(meshes, { recursive: true });
    const path = join(folder, name);
    await writeFile(path, data);
    return { path, fileName: name, folder: meshes, limits: LIMITS, maxObjects: 5 };
  };

  it('stores the meshes of a model and gives bytes back', async () => {
    const input = await parse(STL);
    const [mesh] = (await inWorker({ task: 'parse', input }, undefined, { file })) as { id: string }[];
    expect(mesh).toMatchObject({ name: 'model', triangles: 4, size: [20, 20, 20] });
    await expect(readdir(input.folder)).resolves.toContain(`${mesh.id}.mesh`);
    const display = { task: 'display' as const, input: { folder: input.folder, meshId: mesh.id } };
    const bytes = (await inWorker(display, undefined, { file })) as Uint8Array;
    expect(bytes.byteLength).toBe(4 + 4 * 37);
  });

  it('says why a model is refused, as without a worker', async () => {
    const input = await parse('solid nothing\nendsolid\n');
    const refused = { code: 'model_empty' };
    await expect(inWorker({ task: 'parse', input }, undefined, { file })).rejects.toMatchObject(refused);
    await expect(runHeavy('parse', input)).rejects.toMatchObject(refused);
  });

  it('ends alone when a task needs too much memory or time, or nobody waits for it any more', async () => {
    const vertices = Array.from({ length: 900_000 }, (_, index) => `v ${index} ${index * 7} 0`).join('\n');
    const input = await parse(vertices, 'large.obj');
    const work = { task: 'parse' as const, input };
    await expect(inWorker(work, undefined, { file, heapMb: 24 })).rejects.toBeInstanceOf(HeavyLimitError);
    await expect(inWorker(work, undefined, { file, timeLimitMs: 1 })).rejects.toBeInstanceOf(HeavyLimitError);
    const controller = new AbortController();
    const waiting = inWorker(work, controller.signal, { file });
    controller.abort(new Error('cancelled'));
    await expect(waiting).rejects.toThrow('cancelled');
  });

  it('lets only two tasks run at once, and forgets one that was called off while it waited', async () => {
    const input = await parse(STL);
    const controller = new AbortController();
    const first = [runHeavy('parse', input), runHeavy('parse', input)];
    const calledOff = runHeavy('parse', input, controller.signal);
    const last = runHeavy('parse', input);
    controller.abort(new Error('cancelled'));
    await expect(calledOff).rejects.toThrow('cancelled');
    await expect(Promise.all([...first, last])).resolves.toHaveLength(3);
  });
});
