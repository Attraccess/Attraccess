import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { BridgesService } from '../bridge/bridges.service';
import { FirmwareUpdates } from './firmware';

@Injectable()
export class FirmwareService implements OnModuleDestroy {
  readonly updates: FirmwareUpdates;

  constructor(@Inject(BridgesService) bridges: BridgesService) {
    this.updates = new FirmwareUpdates(bridges);
  }

  onModuleDestroy(): void {
    this.updates.close();
  }
}
