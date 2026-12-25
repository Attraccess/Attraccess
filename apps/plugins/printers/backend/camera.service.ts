// One shared camera picture per printer, fetched only while somebody asks for it.
import { Inject, Injectable } from '@nestjs/common';
import { PRINTERS_CLOCK, type Clock } from './constants';
import type { CameraImage } from './drivers/contract';
import { cameraImage } from './drivers/shared/camera';
import { PrinterConnections } from './printers/connections.service';

const FRESH_MS = 4000;

@Injectable()
export class PrinterCamera {
  private readonly cache = new Map<number, { at: number; image: Promise<CameraImage | null> }>();

  constructor(
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  /** Null when there is no camera or no picture now. */
  snapshot(printerId: number): Promise<CameraImage | null> {
    const now = this.clock().getTime();
    const cached = this.cache.get(printerId);
    if (cached && now - cached.at < FRESH_MS) return cached.image;
    const connection = this.connections.connection(printerId);
    if (!connection?.snapshot().capabilities.has('camera')) return Promise.resolve(null);
    const image = connection
      .cameraSnapshot()
      // The type is read from the bytes, whatever the printer claims.
      .then((picture) => (picture ? cameraImage(picture.data) : null))
      .catch(() => null);
    this.cache.set(printerId, { at: now, image });
    return image;
  }
}
