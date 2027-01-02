// One shared camera picture per printer, fetched only while somebody asks for it.
import { Inject, Injectable } from '@nestjs/common';
import { PRINTERS_CLOCK, type Clock } from './constants';
import type { CameraImage, PrinterConnection } from './drivers/contract';
import { cameraImage } from './drivers/shared/camera';
import { PrinterConnections } from './printers/connections.service';

const FRESH_MS = 4000;

interface Picture {
  image: Promise<CameraImage | null>;
  /** When the printer had answered; null while it is being asked. */
  at: number | null;
}

@Injectable()
export class PrinterCamera {
  /** By connection: the picture of a printer that was removed or got another address goes with it. */
  private readonly pictures = new WeakMap<PrinterConnection, Picture>();

  constructor(
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  /** Null when there is no camera or no picture now. */
  snapshot(printerId: number): Promise<CameraImage | null> {
    const connection = this.connections.connection(printerId);
    if (!connection?.snapshot().capabilities.has('camera')) return Promise.resolve(null);
    const last = this.pictures.get(connection);
    if (last && (last.at === null || this.clock().getTime() - last.at < FRESH_MS)) return last.image;
    const picture: Picture = { image: this.fetch(connection), at: null };
    this.pictures.set(connection, picture);
    // Counted from the answer: a slow camera would otherwise be asked again at once.
    void picture.image.then(() => (picture.at = this.clock().getTime()));
    return picture.image;
  }

  private async fetch(connection: PrinterConnection): Promise<CameraImage | null> {
    try {
      const picture = await connection.cameraSnapshot();
      // The type is read from the bytes, whatever the printer claims.
      return picture && cameraImage(picture.data);
    } catch {
      return null;
    }
  }
}
