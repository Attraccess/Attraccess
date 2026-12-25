// Bambu Lab printers on the local network: MQTT for status and control, FTPS for files, a JPEG stream as camera.
import type { PrinterDriver } from '../contract';
import { bambuConfig } from './config';
import { BambuConnection } from './connection';
import { FILE_EXTENSIONS } from './files';
import { discoverBambu } from './ssdp';
import { testBambu } from './test-connection';

export const bambuDriver: PrinterDriver = {
  id: 'bambu',
  name: 'Bambu Lab',
  setup: [
    {
      key: 'host',
      label: { en: 'IP address', de: 'IP-Adresse' },
      help: {
        en: 'On the printer under Settings > Network. Control also needs LAN Only mode and Developer Mode.',
        de: 'Am Drucker unter Einstellungen > Netzwerk. Zum Steuern sind auch Nur-LAN-Modus und Entwicklermodus nötig.',
      },
      type: 'text',
      required: true,
    },
    {
      key: 'serial',
      label: { en: 'Serial number', de: 'Seriennummer' },
      help: {
        en: 'On the printer under Settings > Device.',
        de: 'Am Drucker unter Einstellungen > Gerät.',
      },
      type: 'text',
      required: true,
    },
    {
      key: 'accessCode',
      label: { en: 'Access code', de: 'Zugangscode' },
      help: {
        en: 'On the printer under Settings > Network (LAN Only).',
        de: 'Am Drucker unter Einstellungen > Netzwerk (Nur LAN).',
      },
      type: 'password',
      required: true,
      secret: true,
    },
  ],
  fileExtensions: FILE_EXTENSIONS,
  discover: (timeoutMs) => discoverBambu(timeoutMs),
  test: (config, context) => testBambu(bambuConfig(config), context),
  connect: (config, context, sink) => new BambuConnection(bambuConfig(config), context, sink),
};
