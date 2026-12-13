import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { BookingFlowService } from '../reader-screens/booking-flow.service';
import { ReaderUiService } from '../reader-ui/reader-ui.service';
import { PreStartService } from './pre-start.service';
import { StartCapacityService } from './start-capacity.service';
import { SessionEndService } from './session-end.service';
import { publishHookServices } from './runtime';

/** Hands the hook services to the plain-function hooks once the Nest module is up (and takes them back on shutdown). */
@Injectable()
export class HookServicePublisher implements OnModuleInit, OnModuleDestroy {
  constructor(
    @Inject(PreStartService) private readonly preStart: PreStartService,
    @Inject(StartCapacityService) private readonly startCapacity: StartCapacityService,
    @Inject(SessionEndService) private readonly sessionEnd: SessionEndService,
    @Inject(ReaderUiService) private readonly readerUi: ReaderUiService,
    @Inject(BookingFlowService) private readonly readerScreens: BookingFlowService,
  ) {}

  onModuleInit(): void {
    publishHookServices({
      preStart: this.preStart,
      startCapacity: this.startCapacity,
      sessionEnd: this.sessionEnd,
      readerUi: this.readerUi,
      readerScreens: this.readerScreens,
    });
  }

  onModuleDestroy(): void {
    publishHookServices(null);
  }
}
