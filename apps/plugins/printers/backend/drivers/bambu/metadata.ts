// What the file of a job says: it is fetched from the printer into a temporary file, read and deleted.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { readSlicedFile } from '../../files/sliced-file';
import type { FileMetadata, PrinterFile, PrinterJob } from '../contract';
import { type PrinterStorage, withoutExtension } from './files';

const MAX_FILE_BYTES = 200 * 1024 * 1024;

/** The stored file of a job the printer only names: the same name without extension, a 3MF first. */
export function fileOfJob(files: PrinterFile[], job: PrinterJob): PrinterFile | null {
  const wanted = withoutExtension(job.fileName);
  const matches = files.filter((file) => file.name === job.fileName || withoutExtension(file.name) === wanted);
  return matches.find((file) => file.name.toLowerCase().endsWith('.3mf')) ?? matches[0] ?? null;
}

export async function readJobMetadata(storage: PrinterStorage, job: PrinterJob): Promise<FileMetadata | null> {
  const path = job.filePath ?? fileOfJob(await storage.list(), job)?.path;
  if (!path) return null;
  const directory = await mkdtemp(join(tmpdir(), 'bambu-job-'));
  try {
    const local = join(directory, 'job');
    await storage.download(path, local, MAX_FILE_BYTES);
    const info = await readSlicedFile(local, basename(path));
    // `plate_2` of a multi-plate 3MF is not told by the job; the first plate with G-code stands for it.
    const plate = info.plates[0];
    if (!plate) return null;
    return {
      grams: plate.grams,
      durationSeconds: plate.durationSeconds,
      materialType: plate.filaments[0]?.type ?? null,
      printerModel: info.printerModel,
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
