import { isFileRefused } from '../../../utils/apiError';
import { prepareFormImageFile, shrinkFormImageFile } from './prepareFormImageFile';

/** Uploads a picked photo. When the server refuses it as it is, a smaller version gets one more try. */
export async function uploadFormImageFile(file: File, upload: (file: File) => Promise<string>): Promise<string> {
  const prepared = await prepareFormImageFile(file);
  try {
    return await upload(prepared);
  } catch (error) {
    // Already shrunk: a second pass would not change the answer.
    const smaller = isFileRefused(error) && prepared === file ? await shrinkFormImageFile(file) : null;
    if (!smaller) throw error;
    return upload(smaller);
  }
}
