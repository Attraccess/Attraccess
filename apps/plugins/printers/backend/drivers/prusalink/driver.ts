// Prusa printers over PrusaLink's HTTP API v1 (MK4, MINI, XL, Core One, and MK3 with PrusaLink).
import {
  PrinterError,
  type DriverConfig,
  type DriverContext,
  type FoundPrinter,
  type PrinterDriver,
  type TestResult,
  type TestResultCode,
} from '../contract';
import { browse } from '../shared/mdns';
import { asText } from '../shared/values';
import type { ApiInfo, ApiStatus } from './api-types';
import { PrusaClient } from './client';
import { PrusaConnection } from './connection';
import { FILE_EXTENSIONS } from './files';

const failed = (result: TestResultCode): TestResult => ({ result, serial: null, name: null, model: null });

async function test(config: DriverConfig, context: DriverContext): Promise<TestResult> {
  const client = new PrusaClient(config, context.timing.requestTimeoutMs);
  try {
    const info = await client.get<ApiInfo>('/api/v1/info');
    const status = await client.get<ApiStatus>('/api/v1/status');
    if (!info || typeof status?.printer?.state !== 'string') return failed('wrong_device');
    return {
      result: 'ok',
      serial: asText(info.serial, 100),
      name: asText(info.name, 100) ?? asText(info.hostname, 100),
      model: null,
    };
  } catch (error) {
    const code = error instanceof PrinterError ? error.code : 'unreachable';
    context.logger.debug(`PrusaLink test failed: ${code}`);
    if (code === 'auth_failed') return failed('auth_failed');
    // It answered, but not as a PrusaLink does.
    return failed(code === 'rejected' ? 'wrong_device' : 'unreachable');
  }
}

async function discover(timeoutMs: number): Promise<FoundPrinter[]> {
  const answers = await browse('_prusalink._tcp.local', timeoutMs);
  return answers.map(({ address, name }) => ({
    driver: 'prusalink',
    name,
    host: address,
    port: null,
    serial: null,
    model: null,
  }));
}

export const prusalinkDriver: PrinterDriver = {
  id: 'prusalink',
  name: 'Prusa',
  description: { en: 'Printers with PrusaLink', de: 'Drucker mit PrusaLink' },
  steps: [
    {
      en: 'Switch on PrusaLink on the printer. Its network settings show the user name and password.',
      de: 'Schalten Sie PrusaLink am Drucker ein. In den Netzwerkeinstellungen stehen Benutzername und Passwort.',
    },
  ],
  statusOnlyHelp: {
    en: 'The printer only reports its status. Check the rights of the PrusaLink user.',
    de: 'Der Drucker meldet nur seinen Status. Prüfen Sie die Rechte des PrusaLink-Benutzers.',
  },
  defaultPort: 80,
  setup: [
    {
      key: 'host',
      label: { en: 'Address', de: 'Adresse' },
      help: { en: 'IP address or host name of the printer', de: 'IP-Adresse oder Hostname des Druckers' },
      type: 'text',
      required: true,
    },
    { key: 'port', label: { en: 'Port', de: 'Port' }, type: 'number', required: false },
    {
      key: 'username',
      label: { en: 'User name', de: 'Benutzername' },
      help: { en: 'Usually “maker”', de: 'In der Regel „maker“' },
      type: 'text',
      required: false,
    },
    {
      key: 'password',
      label: { en: 'Password', de: 'Passwort' },
      help: {
        en: 'Shown on the printer under Settings → Network → PrusaLink',
        de: 'Am Drucker unter Einstellungen → Netzwerk → PrusaLink zu sehen',
      },
      type: 'password',
      required: false,
      secret: true,
    },
    {
      key: 'apiKey',
      label: { en: 'API key', de: 'API-Schlüssel' },
      help: {
        en: 'Only for older firmware that has no password',
        de: 'Nur für ältere Firmware ohne Passwort',
      },
      type: 'password',
      required: false,
      secret: true,
    },
  ],
  fileExtensions: FILE_EXTENSIONS,
  discover,
  test,
  connect: (config, context, sink) => new PrusaConnection(config, context, sink),
};
