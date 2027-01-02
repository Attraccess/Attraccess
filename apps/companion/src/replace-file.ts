import * as fsp from 'fs/promises';

/**
 * Rewrites an existing file in one step, so that a PC switched off meanwhile keeps the old content instead of an empty
 * file. A link stays a link.
 */
export async function replaceFile(file: string, content: string): Promise<void> {
  const target = await fsp.realpath(file);
  await fsp.writeFile(`${target}.tmp`, content, 'utf-8');
  await fsp.rename(`${target}.tmp`, target);
}
