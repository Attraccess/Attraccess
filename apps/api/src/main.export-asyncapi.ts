/* eslint-disable no-console */
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { AsyncApiDocumentBuilder, AsyncApiModule } from 'nestjs-asyncapi';
import { CompanionGateway } from './companion/companion.gateway';
import { CompanionGatewayService } from './companion/companion-gateway.service';
import { CompanionAuthHandler } from './companion/companion-auth.handler';
import { CompanionConnectionLimits } from './companion/companion-connection-limits';
import { COMPANION_DEVICE_STORE } from './companion/companion-device.port';
import { CompanionIpadLocks } from './companion/ipad-locks.service';
import { PinEventsService } from './companion/pin/pin-events.service';
import { PinPhotoSettingsService } from './companion/pin/pin-photo-settings.service';
import { PinPhotosService } from './companion/pin/pin-photos.service';
import { resolveAppVersion } from './config/app.config';
import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';

// Minimal module — only what the scanner needs; deps stubbed so no DB is required
@Module({
  providers: [
    CompanionGateway,
    { provide: CompanionGatewayService, useValue: {} },
    { provide: CompanionAuthHandler, useValue: {} },
    { provide: CompanionConnectionLimits, useValue: {} },
    { provide: CompanionIpadLocks, useValue: {} },
    { provide: COMPANION_DEVICE_STORE, useValue: {} },
    { provide: PinEventsService, useValue: {} },
    { provide: PinPhotosService, useValue: {} },
    { provide: PinPhotoSettingsService, useValue: {} },
  ],
})
class AsyncApiExportModule {}

async function main() {
  const app = await NestFactory.createApplicationContext(AsyncApiExportModule, { logger: false });

  const config = new AsyncApiDocumentBuilder()
    .setTitle('Attraccess Companion WebSocket API')
    .setDescription('WebSocket protocol between the Companion desktop app and the Attraccess server')
    .setVersion(resolveAppVersion())
    .setDefaultContentType('application/json')
    .addServer('companion', {
      host: '{serverHost}',
      pathname: '/api/companion/websocket',
      protocol: 'ws',
      description: 'Companion WebSocket endpoint — replace {serverHost} with the Attraccess server host',
    })
    .build();

  const document = AsyncApiModule.createDocument(app, config);

  const outDir = join(__dirname, '../api');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'asyncapi.json'), JSON.stringify(document, null, 2));
  console.log('AsyncAPI spec written to dist/apps/api/asyncapi.json');

  await app.close();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
