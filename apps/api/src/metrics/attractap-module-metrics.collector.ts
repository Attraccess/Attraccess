import { Injectable, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { LicenseModuleType, LicenseService } from '../license/license.service';
import { isModuleAvailable } from '../license/module-available';
import { MetricsService } from './metrics.service';
import { sharedRefresh } from './shared-refresh';

export const ATTRACTAP_MODULE_CHECK_DEADLINE_MS = 5000;

/**
 * Says at every metrics collection whether the Attractap module is there. Without it every reader is disconnected on
 * purpose, so the reader alerts stay quiet.
 */
@Injectable()
export class AttractapModuleMetricsCollector implements OnModuleInit {
  readonly refresh = sharedRefresh('Checking the Attractap module', ATTRACTAP_MODULE_CHECK_DEADLINE_MS, async () => {
    // Looked up per call: the license module is not part of the metrics module.
    const license = this.moduleRef.get(LicenseService, { strict: false });
    this.metrics.attractapModuleAvailable.set((await isModuleAvailable(license, LicenseModuleType.ATTRACTAP)) ? 1 : 0);
  });

  constructor(
    private readonly metrics: MetricsService,
    private readonly moduleRef: ModuleRef,
  ) {}

  onModuleInit(): void {
    this.metrics.registerRefresher(() => this.refresh());
  }
}
