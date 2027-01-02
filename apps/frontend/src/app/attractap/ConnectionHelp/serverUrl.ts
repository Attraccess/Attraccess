import type { ReaderServer } from '../HardwareSetup/SerialConfigurator/Api/currentServer';

export function serverUrl({ hostname, port, useSSL }: ReaderServer): string {
  return `${useSSL ? 'https' : 'http'}://${hostname}:${port}`;
}
