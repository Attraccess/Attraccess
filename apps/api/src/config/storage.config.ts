import { registerAs } from '@nestjs/config';
import * as path from 'path';
import { z } from 'zod';
import { serverSettings } from '../settings/server-settings';
import { resolveStorageRoot } from './storage-path';

export const DEFAULT_STORAGE_ROOT = path.join(process.cwd(), 'storage');

export const StorageEnvSchema = z.object({
  STORAGE_ROOT: z.string().default(DEFAULT_STORAGE_ROOT),
});

/**
 * Multer limits for a route that takes one uploaded file next to ordinary form fields: the file is cut off while it
 * streams in once it passes the upload limit from Settings (413), and a second file is refused. Pass this function
 * itself as `limits`: multer calls it for each request, so a change in Settings applies at once.
 */
export const singleFileUploadLimits = () => ({
  // Multer refuses a fraction of a byte.
  fileSize: Math.floor(serverSettings().maxFileSizeBytes),
  files: 1,
});

export interface StorageConfigType {
  root: string;
  allowedMimeTypes: readonly ['image/jpeg', 'image/png', 'image/webp'];
  cdn: {
    serveRoot: string;
    root: string;
  };
}

/** URL prefix under which the API serves stored public files (resource images) without authentication. */
export const CDN_SERVE_ROOT = '/cdn';

const storageConfigFactory = (): StorageConfigType => {
  const validatedEnv = StorageEnvSchema.parse(process.env);
  const storageRoot = resolveStorageRoot({ STORAGE_ROOT: validatedEnv.STORAGE_ROOT });

  return {
    root: storageRoot,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
    cdn: { serveRoot: CDN_SERVE_ROOT, root: path.join(storageRoot, 'cdn') },
  };
};

export default registerAs('storage', storageConfigFactory);

// For use in services that need to type the injected config:
// import { StorageConfigType } from 'path/to/storage.config';
// constructor(@Inject(storageConfig.KEY) private storageOptions: StorageConfigType) {}
// Or if using ConfigService:
// constructor(private configService: ConfigService) {
//   const storageOptions = this.configService.get<StorageConfigType>('storage');
// }
// The old AllowedMimeType can be derived from StorageConfigType['allowedMimeTypes'][number] if needed.
export type AllowedMimeType = StorageConfigType['allowedMimeTypes'][number];
