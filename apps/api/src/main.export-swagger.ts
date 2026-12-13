import { join } from 'path';
import { writeFileSync } from 'fs';
import { Logger } from '@nestjs/common';

async function main() {
  Logger.attachBuffer();
  const logger = new Logger('SwaggerExport');
  logger.log('Exporting swagger');

  logger.log('Bootstrapping');

  process.env.DISABLE_PLUGINS = 'true';
  // A build step, never an instance: no license server connection, even if a lifecycle hook ever runs here.
  process.env.LICENSE_SERVER_ENABLED = 'false';
  const main = await import('./main.bootstrap');
  const { app, swaggerDocumentFactory } = await main.bootstrap();

  logger.log('Creating swagger document');
  const distDir = join(__dirname, '../../apps/api-swagger');
  const swaggerDocument = swaggerDocumentFactory();

  logger.log('Writing swagger');
  writeFileSync(join(distDir, 'swagger.json'), JSON.stringify(swaggerDocument, null, 2));

  logger.log('Done');
  await app.close();
  process.exit(0);
}

main();
