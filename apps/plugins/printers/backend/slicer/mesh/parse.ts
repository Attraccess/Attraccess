import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { parseObj } from './obj';
import { parseStl } from './stl';
import { parse3mfModel } from './threemf';
import { ModelError, type ModelLimits, type SourceMesh } from './types';

/** The objects of an uploaded model. Throws `ModelError`. */
export async function parseModel(
  path: string,
  fileName: string,
  limits: ModelLimits,
  maxObjects = Infinity,
): Promise<SourceMesh[]> {
  const meshes = await parse(path, fileName, limits);
  if (meshes.length > maxObjects) throw new ModelError('model_too_complex');
  return meshes;
}

async function parse(path: string, fileName: string, limits: ModelLimits): Promise<SourceMesh[]> {
  const extension = extname(fileName).toLowerCase();
  const name = basename(fileName, extname(fileName));
  if (extension === '.3mf') return parse3mfModel(path, name, limits);
  if (extension !== '.stl' && extension !== '.obj') throw new ModelError('model_unreadable');
  const data = await readFile(path);
  if (data.length === 0) throw new ModelError('model_empty');
  return extension === '.stl' ? parseStl(data, name, limits) : parseObj(data, name, limits);
}
