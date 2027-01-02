// Where uploaded files live: below Attraccess' storage folder, so backups include them. Several API instances have to
// share this folder.
import { resolve } from 'node:path';

export const filesFolder = (env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string =>
  resolve(cwd, env['STORAGE_ROOT'] ?? 'storage', 'plugin-data', 'printers');
