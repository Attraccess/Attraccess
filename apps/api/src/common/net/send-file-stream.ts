import type { Logger } from '@nestjs/common';
import type { Response } from 'express';
import type { ReadStream } from 'fs';

/**
 * Sends an opened file as the response body and closes it reliably. A read error answers 500 while that is still
 * possible, and otherwise ends the connection. Throws (with the file closed) when the headers cannot be set.
 */
export function sendFileStream(
  res: Response,
  stream: ReadStream,
  options: { headers: Record<string, string>; errorMessage: string; logger: Pick<Logger, 'error'> },
): void {
  const { headers, errorMessage, logger } = options;
  stream.on('error', (error) => {
    logger.error(`${errorMessage}: ${error.message}`, error.stack);
    stream.destroy();
    if (res.destroyed) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    // They describe the file, not the error text.
    for (const name of Object.keys(headers)) res.removeHeader(name);
    res.status(500).type('text/plain').send(errorMessage);
  });

  if (res.destroyed || res.socket?.destroyed) {
    stream.destroy();
    return;
  }
  res.once('close', () => stream.destroy());
  try {
    res.set(headers);
  } catch (error) {
    stream.destroy();
    throw error;
  }
  stream.pipe(res);
}
