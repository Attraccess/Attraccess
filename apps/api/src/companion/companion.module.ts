import { Module } from '@nestjs/common';
import { CompanionPersistenceModule } from '../database/adapters/companion/companion-persistence.module';
import { CompanionService } from './companion.service';
import { CompanionDeviceManagementService } from './companion-device-management.service';
import { CompanionGatewayService } from './companion-gateway.service';
import { CompanionAuthHandler } from './companion-auth.handler';
import { CompanionConnectionLimits } from './companion-connection-limits';
import { CompanionGateway } from './companion.gateway';
import { CompanionIpadLocks } from './ipad-locks.service';
import { CompanionDeviceProvider } from './devices/companion-device.provider';
import { CompanionController, CompanionDownloadController } from './companion.controller';
import { PinEventsService } from './pin/pin-events.service';
import { PinPhotoSettingsService } from './pin/pin-photo-settings.service';
import { PinPhotosController } from './pin/pin-photos.controller';
import { PinPhotosService } from './pin/pin-photos.service';
import { SettingsModule } from '../settings/settings.module';
import { DevicesModule } from '../devices/devices.module';
import { ResourceListVisibilityModule } from '../resources/visibility/resource-list-visibility.module';

@Module({
  imports: [CompanionPersistenceModule, DevicesModule, ResourceListVisibilityModule, SettingsModule],
  providers: [
    CompanionService,
    CompanionGatewayService,
    CompanionDeviceManagementService,
    CompanionAuthHandler,
    CompanionConnectionLimits,
    CompanionGateway,
    CompanionIpadLocks,
    CompanionDeviceProvider,
    PinPhotoSettingsService,
    PinEventsService,
    PinPhotosService,
  ],
  controllers: [CompanionController, CompanionDownloadController, PinPhotosController],
})
export class CompanionModule {}
