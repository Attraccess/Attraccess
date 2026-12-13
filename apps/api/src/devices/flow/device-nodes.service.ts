import { Injectable } from '@nestjs/common';
import { DeviceControlService } from './device-control.service';
import { DeviceNodeSchemaService } from './device-node-schema.service';
import { DeviceReadService } from './device-read.service';
import { DeviceWaitService } from './device-wait.service';

/** Everything the flow engine and the flow editor need of the device nodes. */
@Injectable()
export class DeviceNodesService {
  constructor(
    readonly schemas: DeviceNodeSchemaService,
    readonly reads: DeviceReadService,
    readonly waits: DeviceWaitService,
    readonly controls: DeviceControlService,
  ) {}
}
