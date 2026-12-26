import {
  Transport,
  ESPLoader,
  IEspLoaderTerminal,
  FlashModeValues,
  FlashFreqValues,
  FlashSizeValues,
} from 'esptool-js';
import { Mutex } from 'async-mutex';
import type { Command, ConfiguratorTransport, ConnectionStateEvent } from './configurator-transport';

export type { Command, ConnectionStateEvent } from './configurator-transport';

export enum ESPToolsErrorType {
  NO_PORT_SELECTED = 'NO_PORT_SELECTED',
  CONNECTION_FAILED = 'CONNECTION_FAILED',
  PORT_OPEN_FAILED = 'PORT_OPEN_FAILED',
  FLASH_FAILED = 'FLASH_FAILED',
  DEVICE_NOT_FOUND = 'DEVICE_NOT_FOUND',
  FIRMWARE_READ_FAILED = 'FIRMWARE_READ_FAILED',
  RESET_FAILED = 'RESET_FAILED',
  CHIP_MISMATCH = 'CHIP_MISMATCH',
  UNKNOWN_ERROR = 'UNKNOWN_ERROR',
  NO_TRANSPORT_AVAILABLE = 'NO_TRANSPORT_AVAILABLE',
}

export type ESPToolsEventData = {
  connectionState: ConnectionStateEvent;
};

export type ESPToolsEvent = 'connectionState';

/**
 * Baud rate the ROM bootloader talks at. A USB-TTL adapter (manual download mode) flashes faster and falls back to it
 * when the faster rate fails; native USB serial ignores the rate.
 */
const ROM_BAUD_RATE = 115200;
const FAST_BAUD_RATE = 460800;

/** `esp32s3` (firmwares.json) and `ESP32-S3` (esptool-js chip name) name the same chip. */
export function sameChip(a: string, b: string): boolean {
  const normalize = (chip: string) => chip.toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalize(a) === normalize(b);
}

export interface ESPToolsResult<T = unknown> {
  success: boolean;
  error: { type: ESPToolsErrorType; details?: unknown } | null;
  data: T | null;
}

export type EventListener<T = unknown> = (data: T) => void;

export interface UseTransportOptionsBlocking<TResult = unknown> {
  blocking: true;
  fn: (transport: Transport, release: () => void) => Promise<TResult>;
}

export interface UseTransportOptionsNonBlocking<TResult = unknown> {
  blocking: false;
  fn: (transport: Transport) => Promise<TResult>;
}

export class ESPTools implements ConfiguratorTransport {
  public readonly kind = 'serial' as const;

  private constructor() {
    // Private constructor to prevent instantiation
  }

  protected _transport: Transport | null = null;

  protected _transportMutex = new Mutex();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  protected _eventListeners: Map<string, Set<EventListener<any>>> = new Map();

  private static _instance: ESPTools;

  public static getInstance(): ESPTools {
    if (!ESPTools._instance) {
      ESPTools._instance = new ESPTools();
    }
    return ESPTools._instance;
  }

  public async sendCommand(command: Command, waitForResponse = true, timeout = 15000): Promise<string | null> {
    return await this.useTransport({
      blocking: true,
      fn: async (transport, release) => {
        let commandString = `CMND ${command.topic}`;
        if (command.payload) {
          commandString += ` ${command.payload}`;
        }

        commandString += '\n';

        const commandBuffer = new TextEncoder().encode(commandString + '\n');
        console.debug(`Sending command: "${commandString}"`);
        await transport.write(commandBuffer);

        if (!waitForResponse) {
          return null;
        }

        let continueReading = true;
        let buffer = '';

        let resolveResult: ((v: string | null) => void) | null = null;
        const resultPromise = new Promise<string | null>((resolve) => {
          resolveResult = resolve;
        });

        // A silent device (for example a chip waiting in ROM download mode) never sends a line, so rawRead would
        // keep the port locked and this command would hold the transport forever: give up and cancel the read.
        const timeoutId = setTimeout(() => {
          continueReading = false;
          resolveResult?.(null);
          (transport as unknown as { reader?: ReadableStreamDefaultReader }).reader?.cancel().catch((err) => {
            console.error('Failed to cancel the serial read', err);
          });
        }, timeout);

        transport.rawRead(
          (value) => {
            if (!continueReading) return;
            const chunk = new TextDecoder().decode(value);
            buffer += chunk;

            const bufferEndsWithNewLine = buffer.endsWith('\n');
            const lines = buffer.split('\n');
            if (!bufferEndsWithNewLine) {
              buffer = lines.pop() || '';
            } else {
              buffer = '';
            }

            for (const line of lines) {
              const trimmedLine = line.trim();
              if (!trimmedLine) continue;

              const cleaned = trimmedLine.replace(/^[^\x20-\x7E]*/g, '');
              console.debug('Cleaned line:', cleaned);

              const respMatch = cleaned.match(/^RESP\s+(\S+)\s+(.+)$/);
              if (!respMatch) {
                console.debug('No response match');
                continue;
              }

              const responseTopic = respMatch[1];
              const payload = respMatch[2];
              console.debug('Response topic:', responseTopic);

              if (responseTopic !== command.topic) {
                console.debug('Response topic does not match command topic:', responseTopic, '!==', command.topic);
                continue;
              }

              clearTimeout(timeoutId);
              continueReading = false;
              resolveResult?.(payload ?? null);
              return;
            }
          },
          () => !continueReading,
        );

        return await resultPromise;
      },
    });
  }

  public async getSerialOutput(onWrite: (data: Uint8Array) => unknown) {
    return await this.useTransport({
      blocking: false,
      fn: async (transport) => {
        let isConsoleClosed = false;
        const readLoopPromise = transport.rawRead(
          (data) => onWrite(data),
          () => isConsoleClosed,
        );

        return async () => {
          isConsoleClosed = true;
          await readLoopPromise;
        };
      },
    });
  }

  public async disconnect(): Promise<void> {
    if (!this._transport) {
      return;
    }

    try {
      await this._transport.disconnect();
    } catch (err) {
      console.error('Error disconnecting transport:', err);
    } finally {
      this._transport = null;
      this.setConnectionState(false);
    }
  }

  public async hardReset(): Promise<void> {
    return await this.useTransport({
      blocking: true,
      fn: async (transport) => {
        await this._hardReset(transport);
      },
    });
  }

  protected async _hardReset(transport: Transport): Promise<void> {
    await transport.device.setSignals({
      dataTerminalReady: false,
      requestToSend: true,
      dataCarrierDetect: false,
      clearToSend: false,
      ringIndicator: false,
      dataSetReady: false,
    });

    await new Promise((resolve) => setTimeout(resolve, 250));

    await transport.device.setSignals({
      dataTerminalReady: false,
      requestToSend: false,
      dataCarrierDetect: false,
      clearToSend: false,
      ringIndicator: false,
      dataSetReady: false,
    });

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  public async flashFirmware(options: {
    firmware: Blob;
    terminal?: IEspLoaderTerminal;
    onProgress?: (progressPct: number) => unknown;
    flashMode?: FlashModeValues;
    flashFreq?: FlashFreqValues;
    flashSize?: FlashSizeValues;
    /** The chip the image is built for (e.g. `esp32`, `esp32s3`); another detected chip is refused. */
    chip?: string;
    /**
     * The user put the chip into download mode by hand (GPIO0 held at power-up), e.g. through a generic USB-TTL
     * adapter without DTR/RTS wiring: connect without a reset and do not reset afterwards.
     */
    manualDownloadMode?: boolean;
  }): Promise<ESPToolsResult<void>> {
    const { firmware, terminal, onProgress, flashMode, flashFreq, flashSize, chip, manualDownloadMode } = options;
    const resetMode = manualDownloadMode ? 'no_reset' : 'default_reset';

    let firmwareData: Uint8Array;
    try {
      firmwareData = await new Promise<Uint8Array>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(firmware);
      });
    } catch (err) {
      return {
        success: false,
        error: { type: ESPToolsErrorType.FIRMWARE_READ_FAILED, details: err },
        data: null,
      };
    }

    let result: ESPToolsResult<void>;
    try {
      result = await this.useTransport({
        blocking: true,
        fn: async (transport) => {
          try {
            await transport.disconnect();
          } catch (err) {
            console.error(err);
          }

          const connect = async (baudrate: number) => {
            const loader = new ESPLoader({
              transport,
              baudrate,
              romBaudrate: ROM_BAUD_RATE,
              enableTracing: false,
              terminal,
            });
            await loader.main(resetMode);
            return loader;
          };
          let esploader: ESPLoader;
          try {
            esploader = await connect(manualDownloadMode ? FAST_BAUD_RATE : ROM_BAUD_RATE);
          } catch (err) {
            if (!manualDownloadMode) throw err;
            console.warn(`Connecting at ${FAST_BAUD_RATE} baud failed, retrying at ${ROM_BAUD_RATE}`, err);
            try {
              await transport.disconnect();
            } catch (disconnectError) {
              console.error(disconnectError);
            }
            esploader = await connect(ROM_BAUD_RATE);
          }

          const detectedChip = esploader.chip.CHIP_NAME;
          if (chip && !sameChip(chip, detectedChip)) {
            return {
              success: false,
              error: { type: ESPToolsErrorType.CHIP_MISMATCH, details: { expected: chip, detected: detectedChip } },
              data: null,
            };
          }

          await esploader.flashId();

          const ERASE_FIRST = false;

          if (ERASE_FIRST) {
            await esploader.eraseFlash();
          }

          const totalSize = firmware.size;
          let totalWritten = 0;

          await esploader.writeFlash({
            fileArray: [{ data: firmwareData, address: 0 }],
            flashSize: flashSize ?? 'keep',
            flashMode: flashMode ?? 'dio',
            flashFreq: flashFreq ?? '80m',
            eraseAll: false,
            compress: true,
            reportProgress: (_fileIndex: number, written: number, total: number) => {
              const uncompressedWritten = (written / total) * firmwareData.length;
              const currentProgress = totalWritten + uncompressedWritten;
              const percentage = Math.floor((currentProgress / totalSize) * 100);

              const cappedPercentage = Math.min(percentage, 99);

              console.debug(`Writing firmware: ${cappedPercentage}%`);
              if (onProgress) {
                onProgress(cappedPercentage);
              }

              if (written === total) {
                totalWritten += uncompressedWritten;
              }
            },
          });

          // Call onProgress with 100% after flashing is complete
          console.debug('Writing firmware: 100%');
          if (onProgress) {
            onProgress(100);
          }

          return {
            success: true,
            error: null,
            data: undefined,
          };
        },
      });
    } catch (err) {
      const error = err as Error;
      return {
        success: false,
        error: { type: ESPToolsErrorType.FLASH_FAILED, details: error.message },
        data: null,
      };
    }

    // Without reset wiring the user power-cycles the reader instead. The flash may have left the port at the fast
    // baud rate, but the firmware's Serial Configurator answers on the same port at the ROM baud rate.
    if (manualDownloadMode) {
      try {
        await this.useTransport({
          blocking: true,
          fn: async (transport) => {
            await transport.disconnect();
            await transport.connect(ROM_BAUD_RATE);
          },
        });
      } catch (err) {
        console.error('Failed to reopen the serial port at the ROM baud rate', err);
      }
      return result;
    }

    return await this.useTransport({
      blocking: true,
      fn: async (transport) => {
        try {
          await this._hardReset(transport);

          return result;
        } catch (err) {
          return {
            success: false,
            error: { type: ESPToolsErrorType.RESET_FAILED, details: err },
            data: null,
          };
        }
      },
    });
  }

  public async connectToDevice(baudRate = 115200): Promise<ESPToolsResult<null>> {
    if (this.isConnected) {
      return {
        success: true,
        error: null,
        data: null,
      };
    }

    try {
      // Request port from user
      const port = await navigator.serial.requestPort();

      port.addEventListener('disconnect', () => {
        this._transport = null;
        this.setConnectionState(false);
      });

      try {
        // Open connection with ESP-specific settings
        await port.open({
          baudRate: 115200,
          bufferSize: 8192,
        });
      } catch (err) {
        const error = err as Error;
        console.error(error);
        return {
          success: false,
          error: { type: ESPToolsErrorType.PORT_OPEN_FAILED, details: error.message },
          data: null,
        };
      }

      try {
        await port.close();
      } catch (err) {
        console.error(err);
      }

      // Kept only once it is connected: otherwise the next try would report success without connecting.
      const transport = new Transport(port);
      await transport.connect(baudRate);
      this._transport = transport;
      this.setConnectionState(true);
    } catch (err) {
      const error = err as Error;
      if (error.name === 'NotFoundError') {
        return {
          success: false,
          error: { type: ESPToolsErrorType.NO_PORT_SELECTED, details: error.message },
          data: null,
        };
      }
      return {
        success: false,
        error: { type: ESPToolsErrorType.CONNECTION_FAILED, details: error.message },
        data: null,
      };
    }

    return {
      success: true,
      error: null,
      data: null,
    };
  }

  protected async useTransport<TResult = unknown>(
    opts: UseTransportOptionsBlocking<TResult> | UseTransportOptionsNonBlocking<TResult>,
  ): Promise<TResult> {
    let transport: Transport = this._transport as Transport;

    if (!this._transport) {
      const connectionResult = await this.connectToDevice();
      if (!connectionResult.success) {
        throw new Error('Failed to connect to device');
      }
      transport = this._transport as unknown as Transport;
    }

    const release = await this._transportMutex.acquire();

    try {
      if (opts.blocking) {
        return await opts.fn(transport, release);
      }

      return await (opts as UseTransportOptionsNonBlocking<TResult>).fn(transport);
    } catch (err) {
      if (!transport.device.connected) {
        console.debug('Device disconnected, disconnecting transport');
        this.setConnectionState(false);
        this._transport = null;
        throw err;
      }

      console.error('Error using transport:', err);
      if (
        err instanceof Error &&
        (err.message.includes('The port is closed') || err.message.includes('The device has been lost.'))
      ) {
        this.disconnect().catch((err) => {
          console.error('Error disconnecting transport:', err);
        });
      }

      throw err;
    } finally {
      release();
    }
  }

  protected setConnectionState(connected: boolean): void {
    this.emit('connectionState', {
      connected,
      timestamp: Date.now(),
    } as ConnectionStateEvent);
  }

  public off<TEvent extends ESPToolsEvent>(event: TEvent, listener: EventListener<ESPToolsEventData[TEvent]>): void {
    const listeners = this._eventListeners.get(event);
    if (listeners) {
      listeners.delete(listener);
      if (listeners.size === 0) {
        this._eventListeners.delete(event);
      }
    }
  }

  public on<TEvent extends ESPToolsEvent>(event: TEvent, listener: EventListener<ESPToolsEventData[TEvent]>): void {
    if (!this._eventListeners.has(event)) {
      this._eventListeners.set(event, new Set());
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (this._eventListeners.get(event) as Set<EventListener<any>>).add(listener);
  }

  protected emit<TEvent extends ESPToolsEvent>(event: TEvent, data: ESPToolsEventData[TEvent]): void {
    const listeners = this._eventListeners.get(event);
    if (listeners) {
      listeners.forEach((listener) => {
        try {
          listener(data);
        } catch (error) {
          console.error(`Error in event listener for ${event}:`, error);
        }
      });
    }
  }

  public get isConnected(): boolean {
    return !!this._transport;
  }
}
