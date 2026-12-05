import { Module } from '@nestjs/common';
import { ResourceHealthModule } from '../health/resource-health.module';
import { ResourceMaintenanceModule } from '../maintenances/maintenance.module';
import { ResourceUsageModule } from '../usage/resourceUsage.module';
import { ResourceListVisibilityModule } from '../visibility/resource-list-visibility.module';
import { ResourceStatusController } from './resource-status.controller';
import { ResourceStatusService } from './resource-status.service';

@Module({
  imports: [ResourceListVisibilityModule, ResourceHealthModule, ResourceMaintenanceModule, ResourceUsageModule],
  controllers: [ResourceStatusController],
  providers: [ResourceStatusService],
})
export class ResourceStatusModule {}
