// The files stored in OctoPrint's upload folder.
import { openAsBlob } from 'node:fs';
import { PrinterError, type FileMetadata, type PrinterFile, type PrinterJob } from '../contract';
import { encodePath } from '../shared/http';
import { asNumber, asObject, asText, baseName } from '../shared/values';
import type { FileEntry, JobInfo } from './api-types';
import type { OctoPrintClient } from './client';
import { weightOf } from './status';

export const FILE_EXTENSIONS = ['.gcode', '.gco'] as const;
/** An upload also gets the time it takes at this speed, on top of the request time limit. */
const UPLOAD_BYTES_PER_MS = 200;
const MAX_DEPTH = 10;
const MAX_FILES = 5000;

const printable = (name: string) => FILE_EXTENSIONS.some((extension) => name.toLowerCase().endsWith(extension));

const toIso = (seconds: number | null) =>
  seconds === null || Math.abs(seconds) > 1e11 ? null : new Date(seconds * 1000).toISOString();

export async function listFiles(client: OctoPrintClient): Promise<PrinterFile[]> {
  const answer = await client.get<{ files?: unknown }>('/api/files/local?recursive=true');
  if (!Array.isArray(answer?.files)) throw new PrinterError('rejected', 'unexpected answer');
  const files: PrinterFile[] = [];
  const walk = (entries: unknown[], depth: number) => {
    for (const raw of entries) {
      const entry = asObject(raw) as FileEntry | null;
      if (!entry || files.length >= MAX_FILES) continue;
      if (Array.isArray(entry.children) && depth < MAX_DEPTH) walk(entry.children, depth + 1);
      const path = asText(entry.path, 1000);
      if (entry.type === 'folder' || !path || !printable(path)) continue;
      files.push({
        path,
        name: asText(entry.name, 400) ?? baseName(path),
        sizeBytes: asNumber(entry.size),
        modifiedAt: toIso(asNumber(entry.date)),
      });
    }
  };
  walk(answer.files, 0);
  return files;
}

export async function uploadFile(
  client: OctoPrintClient,
  localPath: string,
  fileName: string,
  timeoutMs: number,
): Promise<string> {
  let file: Blob;
  try {
    file = await openAsBlob(localPath);
  } catch {
    throw new PrinterError('invalid', 'the file cannot be read');
  }
  const form = new FormData();
  form.append('file', file, fileName);
  const answer = await client.post<{ files?: { local?: { path?: unknown } } }>(
    '/api/files/local',
    form,
    timeoutMs + Math.ceil(file.size / UPLOAD_BYTES_PER_MS),
  );
  return asText(answer?.files?.local?.path, 1000) ?? fileName;
}

/** What OctoPrint's analysis knows about a file, and the weight of the current job when it is that file. */
export async function jobMetadata(
  client: OctoPrintClient,
  job: PrinterJob,
  current: JobInfo | null,
): Promise<FileMetadata | null> {
  const path = job.filePath ?? job.fileName;
  let entry: FileEntry | null = null;
  try {
    entry = await client.get<FileEntry>(`/api/files/local/${encodePath(path)}`);
  } catch {
    // An unknown file, or one on the SD card.
  }
  const analysis = entry?.gcodeAnalysis;
  const isCurrent = current?.file?.path === path;
  const grams = weightOf(analysis?.filament) ?? (isCurrent ? weightOf(current?.filament) : null);
  const duration = asNumber(analysis?.estimatedPrintTime) ?? (isCurrent ? asNumber(current?.estimatedPrintTime) : null);
  if (grams === null && !duration) return null;
  return {
    grams,
    durationSeconds: duration ? Math.round(duration) : null,
    materialType: null,
    printerModel: null,
  };
}
