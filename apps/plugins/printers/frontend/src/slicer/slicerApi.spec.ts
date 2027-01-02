// @vitest-environment node
// The requests of the slicer pages against the routes of the backend and what it sends.
import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SlicerAdminController } from '../../../backend/api/slicer-admin.controller';
import { SlicerController } from '../../../backend/api/slicer.controller';
import { readToolpath, serializeToolpath } from '../../../backend/slicer/toolpath';
import { client } from '../api';
import { errorText } from '../shared/errorText';
import { readLayerPath } from './scene/meshData';
import * as api from './slicerApi';

const routes = [SlicerController, SlicerAdminController].flatMap(({ prototype }) =>
  Object.getOwnPropertyNames(prototype).flatMap((name) => {
    const handler = (prototype as unknown as Record<string, object>)[name];
    const path: string | undefined = Reflect.getMetadata('path', handler);
    if (path === undefined) return [];
    const pattern = new RegExp(`^/${path.replace(/:\w+/g, '[^/]+')}$`);
    return [{ name, pattern, method: RequestMethod[Reflect.getMetadata('method', handler)] }];
  }),
);

const fetch = vi.spyOn(client, 'fetch');
const answer = (body: string, status = 200) =>
  fetch.mockImplementation(async () => new Response(status === 204 ? null : body, { status }));

beforeEach(() => void answer('null'));
afterEach(() => void fetch.mockReset());

const file = new File(['x'], 'my part.stl');
/** Every function that asks the API, with the handler it is meant for. */
const calls: Record<string, [handler: string, call: () => Promise<unknown>]> = {
  fetchSlicer: ['context', () => api.fetchSlicer(3)],
  fetchOverview: ['overview', () => api.fetchOverview()],
  fetchLibrary: ['list', () => api.fetchLibrary(true)],
  createFile: ['create', () => api.createFile(file, 3)],
  fetchHead: ['head', () => api.fetchHead(5)],
  fetchStandings: ['printers', () => api.fetchStandings(5)],
  deleteModel: ['remove', () => api.deleteModel(5)],
  fetchFileOn: ['view', () => api.fetchFileOn(5, 3)],
  addModel: ['addModel', () => api.addModel(5, 3, file, { write: 'w1', seen: null, keep: [] })],
  saveFile: ['update', () => api.saveFile(5, 3, { name: 'x' })],
  sliceFile: ['slice', () => api.sliceFile(5, 3, 'r1', null)],
  fetchJob: ['job', () => api.fetchJob(5, 3)],
  cancelJob: ['cancel', () => api.cancelJob(5, 7)],
  fetchMesh: ['mesh', () => api.fetchMesh(5, 'm1')],
  fetchToolpath: ['toolpath', () => api.fetchToolpath(5, 3, 7, true)],
  uploadSliced: ['upload', () => api.uploadSliced(file)],
  fetchSliced: ['sliced', () => api.fetchSliced(5)],
  saveSlicedPrinters: ['setPrinters', () => api.saveSlicedPrinters(5, [3])],
  deleteSliced: ['removeSliced', () => api.deleteSliced(5)],
  fetchSlicerSettings: ['view', () => api.fetchSlicerSettings()],
  saveSlicerSettings: ['save', () => api.saveSlicerSettings({ concurrency: 1 })],
  fetchSlicerStatus: ['status', () => api.fetchSlicerStatus()],
  fetchMachineProfiles: ['machines', () => api.fetchMachineProfiles()],
  fetchProfiles: ['profiles', () => api.fetchProfiles(3, 'n04')],
  fetchMachineOptions: [
    'options',
    () => api.fetchMachineOptions({ source: 'builtin', vendor: 'BBL', name: 'A1 mini' }),
  ],
  fetchImportedProfiles: ['imported', () => api.fetchImportedProfiles()],
  importProfile: ['import', () => api.importProfile('{}')],
  deleteProfile: ['removeProfile', () => api.deleteProfile(4)],
  fetchSlicing: ['slicing', () => api.fetchSlicing(3)],
  saveSlicing: ['saveSlicing', () => api.saveSlicing(3, { membersMaySlice: true })],
};

it('knows every function that asks the API', () => {
  const helpers = ['slicerPath', 'isModelFile', 'canSlice'];
  const functions = Object.entries(api).flatMap(([name, value]) => (typeof value === 'function' ? [name] : []));
  expect(functions.filter((name) => !helpers.includes(name)).sort()).toEqual(Object.keys(calls).sort());
});

it.each(Object.entries(calls))('%s asks a route the backend has', async (_name, [handler, call]) => {
  await call();
  expect(fetch).toHaveBeenCalledTimes(1);
  const [path, init] = fetch.mock.calls[0];
  const matching = routes.filter(
    ({ pattern, method }) => pattern.test(path.split('?')[0]) && method === (init?.method ?? 'GET'),
  );
  // Nest takes the first one that matches.
  expect(matching[0]?.name).toBe(handler);
});

it('tells why a model or the layers cannot be loaded, in the language of the page', async () => {
  const text = { en: 'The project does not exist.', de: 'Das Projekt gibt es nicht.' };
  const help = { en: 'https://wiki.example/en', de: 'https://wiki.example/de' };
  answer(JSON.stringify({ message: text.en, code: 'project_missing', text, help }), 404);
  const refused = await api.fetchMesh(5, 'm1').catch((failure: unknown) => failure);
  expect(refused).toMatchObject({ status: 404, code: 'project_missing', help });
  expect(errorText(refused, 'de')).toBe(text.de);

  answer('<html>Bad gateway</html>', 502);
  for (const call of [() => api.fetchToolpath(5, 3, 7, false), () => api.fetchLibrary(false)]) {
    const failed = await call().catch((failure: unknown) => failure);
    expect(errorText(failed, 'de')).toBe('Die Anfrage ist fehlgeschlagen (HTTP 502).');
    expect(errorText(failed, 'en')).toBe('Request failed (HTTP 502).');
  }
});

it('reads the layers the way the backend writes them', () => {
  const gcode = [
    'M83',
    ';LAYER_CHANGE',
    ';Z:0.2',
    ';TYPE:Outer wall',
    ';WIDTH:0.42',
    ';HEIGHT:0.2',
    'G1 X10 Y10',
    'G1 X20 Y10 E1',
    ';LAYER_CHANGE',
    ';Z:0.4',
    'T1',
    ';TYPE:Brücke',
    ';WIDTH:0.6',
    ';HEIGHT:0.28',
    'G1 X20 Y30.5 E1',
    'G1 X5 Y30.5 E1',
  ].join('\n');
  const sent = serializeToolpath(readToolpath(Buffer.from(gcode)).toolpath);
  // As it arrives: a buffer of its own.
  const read = readLayerPath(Uint8Array.from(sent).buffer);
  expect(read.layers).toEqual([
    { z: 0.2, start: 0, count: 1 },
    { z: 0.4, start: 1, count: 2 },
  ]);
  expect([...read.lines]).toEqual([10, 10, 20, 10, 20, 10, 20, 30.5, 20, 30.5, 5, 30.5]);
  expect([...read.feature].map((index) => read.features[index])).toEqual(['Outer wall', 'Brücke', 'Brücke']);
  expect([...read.tool]).toEqual([0, 1, 1]);
  expect([[...read.width], [...read.height]]).toEqual([
    [42, 60, 60],
    [20, 28, 28],
  ]);
  expect(read.truncated).toBe(false);
});
