import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { CompanionDeviceChanges, CompanionDeviceRecord } from '@attraccess/application-models';
import { randomBytes } from 'crypto';
import { genSalt, hash, compare } from 'bcrypt';
import { createReadStream, existsSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import type { Readable } from 'stream';
import { HandshakeLimiter } from '../attractap/security/handshake-limiter';
import { COMPANION_MAX_ACTIVE_BCRYPT, COMPANION_MAX_WAITING_BCRYPT } from './companion-connection-limits';
import { COMPANION_DEVICE_STORE, type CompanionDeviceStore } from './companion-device.port';
import { CompanionManifestDto, CompanionVersionDto } from './dtos/companion.dto';

@Injectable()
export class CompanionService {
  private readonly logger = new Logger(CompanionService.name);
  private readonly assetsDir: string;
  private manifest: CompanionManifestDto | null = null;
  /** Hashing keeps a CPU core busy: only a few at once, the others wait for their turn. */
  private readonly hashing = new HandshakeLimiter(COMPANION_MAX_ACTIVE_BCRYPT, COMPANION_MAX_WAITING_BCRYPT);

  constructor(
    @Inject(COMPANION_DEVICE_STORE)
    private readonly devices: CompanionDeviceStore,
  ) {
    this.assetsDir = join(__dirname, 'assets', 'companion-app');
    const manifestPath = join(this.assetsDir, 'companions.json');
    if (existsSync(manifestPath)) {
      try {
        this.manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as CompanionManifestDto;
        this.logger.log(
          `Loaded companion manifest: version=${this.manifest.version}, platforms=${this.manifest.platforms.length}`,
        );
      } catch (err) {
        this.logger.error(`Failed to parse companions.json: ${(err as Error).message}`);
      }
    } else {
      this.logger.warn(`companions.json not found at: ${manifestPath}`);
    }
  }

  // --- Binary download ---

  getManifest(): CompanionManifestDto | null {
    return this.manifest;
  }

  getLatestVersion(): CompanionVersionDto | null {
    if (!this.manifest) return null;
    return { version: this.manifest.version, buildId: this.manifest.buildId };
  }

  getBinaryStream(platform: string, arch: string): { stream: Readable; size: number; filename: string } {
    if (!this.manifest) {
      throw new NotFoundException('No companion manifest available');
    }

    const entry = this.manifest.platforms.find((p) => p.platform === platform && p.arch === arch);
    if (!entry) {
      throw new NotFoundException(`No companion binary for platform=${platform} arch=${arch}`);
    }

    const binaryPath = join(this.assetsDir, entry.filename);
    if (!existsSync(binaryPath)) {
      this.logger.error(`Companion binary not found on disk: ${binaryPath}`);
      throw new NotFoundException(`Companion binary file not found for platform=${platform} arch=${arch}`);
    }

    const { size } = statSync(binaryPath);
    return { stream: createReadStream(binaryPath), size, filename: entry.filename };
  }

  // --- Device management ---

  /** Throws when `signal` aborts before the device is stored. */
  async createDevice(signal?: AbortSignal): Promise<{ device: CompanionDeviceRecord; token: string }> {
    const token = randomBytes(32).toString('hex');
    const tokenHash = await this.whenHashingIsFree(async () => hash(token, await genSalt(10)), signal);
    signal?.throwIfAborted();
    const name = randomBytes(3).toString('base64url').slice(0, 4);

    const device = await this.devices.registerDevice({ name, tokenHash });
    this.logger.log(`Registered new companion device id=${device.id}`);
    return { device, token };
  }

  async findById(id: number): Promise<CompanionDeviceRecord | null> {
    return this.devices.findDevice(id);
  }

  /** Throws when `signal` aborts before the check starts. */
  async verifyToken(device: CompanionDeviceRecord, token: string, signal?: AbortSignal): Promise<boolean> {
    return this.whenHashingIsFree(() => compare(token, device.tokenHash), signal);
  }

  private async whenHashingIsFree<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    const release = await this.hashing.acquire(signal);
    try {
      // It may have aborted after the slot was granted.
      signal?.throwIfAborted();
      return await work();
    } finally {
      release();
    }
  }

  async touchLastConnection(device: CompanionDeviceRecord, appVersion?: string): Promise<void> {
    await this.devices.recordConnection(device.id, appVersion);
  }

  async findAll(): Promise<CompanionDeviceRecord[]> {
    return this.devices.listDevices();
  }

  async update(id: number, changes: CompanionDeviceChanges): Promise<CompanionDeviceRecord> {
    return this.devices.updateDevice(id, changes);
  }

  async delete(id: number): Promise<void> {
    await this.devices.deleteDevice(id);
  }
}
