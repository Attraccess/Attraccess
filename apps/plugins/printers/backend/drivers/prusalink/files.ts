// The files stored on a PrusaLink printer: list, upload, delete and what the printer read from them.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { parseDuration } from '../../files/gcode';
import { PrinterError, type FileMetadata, type PrinterFile } from '../contract';
import { refusal } from '../shared/http';
import { asNumber, asObject, asText } from '../shared/values';
import type { ApiFile, ApiStorageList } from './api-types';
import { discard, type PrusaClient } from './client';

export const FILE_EXTENSIONS = ['.bgcode', '.gcode'] as const;

const MAX_DEPTH = 6;
const MAX_FOLDERS = 200;
const MAX_FILES = 2000;
/** The slowest upload that is waited for. */
const UPLOAD_BYTES_PER_SECOND = 50_000;

/** The segments of a `storage/folder/file` path; refuses anything that could reach outside it. */
function segments(path: string): string[] {
  const parts = path.split('/').filter((part) => part !== '');
  if (parts.length < 1 || parts.some((part) => part === '.' || part === '..' || /[\\\p{Cc}]/u.test(part)))
    throw new PrinterError('invalid', 'invalid path');
  return parts;
}

export const fileUrl = (path: string): string => `/api/v1/files/${segments(path).map(encodeURIComponent).join('/')}`;

interface Storage {
  path: string;
  readOnly: boolean;
}

async function storages(client: PrusaClient): Promise<Storage[]> {
  const answer = await client.get<ApiStorageList>('/api/v1/storage');
  const list = Array.isArray(answer?.storage_list) ? answer.storage_list : [];
  return list.flatMap((item) => {
    const path = asText(item?.path)?.replace(/^\/+|\/+$/g, '');
    return path && item.available === true ? [{ path, readOnly: item.read_only === true }] : [];
  });
}

const printable = (name: string): boolean => FILE_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext));

function printerFile(entry: ApiFile, path: string, name: string): PrinterFile {
  const seconds = asNumber(entry.m_timestamp);
  return {
    path,
    name,
    sizeBytes: asNumber(entry.size),
    modifiedAt: seconds !== null && seconds > 0 && seconds < 1e11 ? new Date(seconds * 1000).toISOString() : null,
  };
}

export async function listFiles(client: PrusaClient): Promise<PrinterFile[]> {
  const files: PrinterFile[] = [];
  const folders = (await storages(client)).map((storage) => ({ path: storage.path, depth: 0 }));
  for (let index = 0; index < folders.length && index < MAX_FOLDERS; index += 1) {
    const { path, depth } = folders[index];
    const folder = await client.get<ApiFile>(fileUrl(path));
    for (const child of Array.isArray(folder?.children) ? (folder.children as ApiFile[]) : []) {
      const short = asText(child?.name, 255);
      if (!short || short.startsWith('.') || /[\\/]/.test(short)) continue;
      const name = asText(child.display_name, 255) ?? short;
      if (child.type === 'FOLDER') {
        if (depth < MAX_DEPTH) folders.push({ path: `${path}/${short}`, depth: depth + 1 });
      } else if (printable(name) && files.length < MAX_FILES) {
        files.push(printerFile(child, `${path}/${short}`, name));
      }
    }
  }
  return files;
}

export async function uploadFile(
  client: PrusaClient,
  localPath: string,
  fileName: string,
  timeoutMs: number,
): Promise<string> {
  if (/[\\/]/.test(fileName)) throw new PrinterError('invalid', 'invalid file name');
  const { size } = await stat(localPath).catch(() => {
    throw new PrinterError('invalid', 'file not readable');
  });
  // Asking for the storage first also gets a fresh nonce before the file is sent.
  const storage = (await storages(client)).find((item) => !item.readOnly);
  if (!storage) throw new PrinterError('rejected', 'no writable storage');
  const path = `${storage.path}/${fileName}`;
  const streams: Readable[] = [];
  try {
    const response = await client.request('PUT', fileUrl(path), {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(size),
        Overwrite: '?1',
        'Print-After-Upload': '?0',
      },
      body: () => {
        const stream = createReadStream(localPath);
        streams.push(stream);
        return Readable.toWeb(stream) as unknown as RequestInit['body'];
      },
      timeoutMs: timeoutMs + Math.ceil(size / UPLOAD_BYTES_PER_SECOND) * 1000,
    });
    await discard(response);
    if (!response.ok) throw refusal(response.status);
    return path;
  } finally {
    for (const stream of streams) stream.destroy();
  }
}

export async function deleteFile(client: PrusaClient, path: string): Promise<void> {
  const response = await client.request('DELETE', fileUrl(path));
  await discard(response);
  if (!response.ok) throw refusal(response.status);
}

export function fileMetadata(meta: unknown): FileMetadata | null {
  const values = asObject(meta);
  if (!values) return null;
  const perTool = values['filament used [g] per tool'];
  const known = Array.isArray(perTool) ? perTool.map(asNumber).filter((value) => value !== null) : [];
  const result: FileMetadata = {
    // 0 means that the slicer did not know the weight.
    grams: asNumber(values['filament used [g]']) || known.reduce<number>((sum, value) => sum + (value ?? 0), 0) || null,
    durationSeconds:
      asNumber(values['estimated_print_time']) ??
      asNumber(values['print_time']) ??
      parseDuration(asText(values['estimated printing time (normal mode)'])),
    materialType: asText(values['filament_type'], 40),
    printerModel: asText(values['printer_model'], 60),
  };
  return Object.values(result).some((value) => value !== null) ? result : null;
}
