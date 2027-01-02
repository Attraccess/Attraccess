/** What an announcement or a heartbeat of a controller changes in its registration. */
import { PluginStorageUniqueViolation } from '@attraccess/plugins-backend-sdk';
import {
  compatibilityError,
  DISCOVERY_ROOT,
  heartbeatFromObject,
  parseAnnouncement,
  parseObject,
  type WagoAnnouncement,
  type WagoHeartbeat,
} from '../protocol/index';
import { canonicalEnvelope, freshness, sourceTime } from '../devices/live/envelope';
import { MAX_STORED_SEQUENCE } from '../storage';
import type { WagoCore } from './core';
import type { WagoEnrollment } from './enrollment.entity';
import type { WagoController } from './entity';
import { hash, isValidHardwareId } from './model';

export class WagoInbound {
  constructor(
    private readonly core: WagoCore,
    private readonly validEnrollment: (
      secret: string,
      serverId: number,
      hardwareId: string,
    ) => Promise<WagoEnrollment | null>,
  ) {}

  async onHeartbeat(hardwareId: string, payload: Buffer): Promise<void> {
    const parsed = this.parseHeartbeatPayload(hardwareId, payload);
    if (!parsed) return;
    const { heartbeat, rawHeartbeat } = parsed;
    const canonical = canonicalEnvelope(rawHeartbeat, 'heartbeat');
    const controller = await this.core.tables.controllers.findOne({ where: { hardwareId } });
    if (
      !controller ||
      controller.trustState !== 'claimed' ||
      (!canonical && heartbeat.sequence !== undefined && heartbeat.sequence < Number(controller.lastSequence))
    )
      return;
    const now = new Date().toISOString();
    // A rejected packet must not refresh checkpoints or overwrite runtime metadata either.
    if (!this.core.values.ingest(controller.id, 'heartbeat', payload)) return;
    const heartbeatAt = this.core.values.heartbeatAt(controller.id);
    // An older canonical heartbeat than the persisted one is not a sign of life.
    if (canonical && (sourceTime(heartbeatAt) ?? 0) < (sourceTime(controller.lastHeartbeatAt) ?? 0)) return;
    // Avoid a database write for every permanent heartbeat.
    if (
      controller.lastHeartbeatAt &&
      freshness(controller.lastSeenAt, Date.now(), 30_000) === 'fresh' &&
      !heartbeatMetadataChanged(controller, heartbeat)
    )
      return;
    await this.checkpointHeartbeat(controller, heartbeat, canonical, heartbeatAt, now);
  }

  /** Parse a heartbeat for the expected controller; malformed packets are ignored. */
  private parseHeartbeatPayload(
    hardwareId: string,
    payload: Buffer,
  ): { heartbeat: WagoHeartbeat; rawHeartbeat: Record<string, unknown> } | undefined {
    let heartbeat: WagoHeartbeat, rawHeartbeat: Record<string, unknown>;
    try {
      // Decode once; the same bounded object feeds both the heartbeat and the raw envelope fields.
      rawHeartbeat = parseObject(payload, 'announcement');
      heartbeat = heartbeatFromObject(rawHeartbeat);
    } catch (error) {
      this.core.context.logger.warn(
        `Ignoring invalid WAGO heartbeat: ${error instanceof Error ? error.message : String(error)}`,
      );
      return undefined;
    }
    if (heartbeat.hardwareId !== hardwareId) return undefined;
    return { heartbeat, rawHeartbeat };
  }

  /** Persist a heartbeat checkpoint. Canonical heartbeats record their source
   * time; legacy heartbeats advance the sequence and use receipt time.
   */
  private async checkpointHeartbeat(
    controller: WagoController,
    heartbeat: WagoHeartbeat,
    canonical: boolean,
    heartbeatAt: string | undefined,
    now: string,
  ): Promise<void> {
    controller.protocolVersion = heartbeat.protocolVersion;
    controller.runtimeVersion = heartbeat.runtimeVersion;
    controller.capabilities = JSON.stringify(heartbeat.capabilities);
    if (!canonical) {
      const legacySequence = this.core.values.read(controller.id).legacyHeartbeatSequence;
      if (typeof legacySequence === 'number' && legacySequence <= MAX_STORED_SEQUENCE)
        controller.lastSequence = String(legacySequence);
      controller.lastHeartbeatAt = now;
    } else {
      controller.lastHeartbeatAt = heartbeatAt ?? controller.lastHeartbeatAt;
    }
    controller.lastSeenAt = now;
    controller.compatibilityError = compatibilityError(heartbeat);
    controller.updatedAt = now;
    // A heartbeat may have loaded this entity before a concurrent SSH network
    // change commits. Persist telemetry fields only; never overwrite that
    // operation's broker, credential or enrollment bindings with an old snapshot.
    await this.core.tables.controllers.update(
      { id: controller.id },
      {
        protocolVersion: controller.protocolVersion,
        runtimeVersion: controller.runtimeVersion,
        capabilities: controller.capabilities,
        lastSequence: controller.lastSequence,
        lastHeartbeatAt: controller.lastHeartbeatAt,
        lastSeenAt: controller.lastSeenAt,
        compatibilityError: controller.compatibilityError,
        updatedAt: controller.updatedAt,
      },
    );
  }

  async onDiscovery(serverId: number, topic: string, payload: Buffer): Promise<void> {
    const hardwareId = topic.slice(`${DISCOVERY_ROOT}/`.length);
    if (!isValidHardwareId(hardwareId)) return;
    const announcement = this.readAnnouncement(topic, hardwareId, payload);
    if (!announcement) return;
    const enrollment = await this.announcedEnrollment(announcement, serverId, hardwareId, topic);
    if (!enrollment) return;
    const existing = await this.core.tables.controllers.findOne({ where: { hardwareId } });
    if (existing?.trustState === 'claimed') return; // Discovery can never modify trusted identity or configuration.
    const stored = await this.storeDiscovered(existing, announcement, enrollment, serverId);
    if (stored === 'raced') return this.onDiscovery(serverId, topic, payload);
  }

  /** The valid announcement of a discovery message, or null (with a warning) when it must be ignored. */
  private readAnnouncement(topic: string, hardwareId: string, payload: Buffer): WagoAnnouncement | null {
    let announcement: WagoAnnouncement;
    try {
      announcement = parseAnnouncement(payload);
    } catch (error) {
      this.core.context.logger.warn(
        `Ignoring invalid WAGO announcement: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
    if (announcement.sequence !== undefined && announcement.sequence > MAX_STORED_SEQUENCE) {
      this.core.context.logger.warn(`Ignoring WAGO announcement with a sequence beyond 15 digits on ${topic}`);
      return null;
    }
    if (announcement.hardwareId === hardwareId) return announcement;
    this.core.context.logger.warn(`Ignoring WAGO announcement with mismatched hardware ID on ${topic}`);
    return null;
  }

  private async announcedEnrollment(
    announcement: WagoAnnouncement,
    serverId: number,
    hardwareId: string,
    topic: string,
  ): Promise<WagoEnrollment | null> {
    const enrollment = announcement.enrollmentSecret
      ? await this.validEnrollment(announcement.enrollmentSecret, serverId, hardwareId)
      : null;
    if (!enrollment) {
      this.core.context.logger.warn(`Ignoring WAGO announcement without a valid enrollment secret on ${topic}`);
    }
    return enrollment;
  }

  /**
   * Records the announcement as an untrusted controller. Returns the stored controller, null when a concurrent claim
   * won the race, or 'raced' when a concurrent announcement inserted the controller first.
   */
  private async storeDiscovered(
    existing: WagoController | null,
    announcement: WagoAnnouncement,
    enrollment: WagoEnrollment,
    serverId: number,
  ): Promise<WagoController | 'raced' | null> {
    const now = new Date().toISOString();
    const discovered = {
      mqttServerId: serverId,
      enrollmentId: enrollment.id,
      pairingCodeHash: hash(announcement.pairingCode),
      fingerprint: announcement.fingerprint ?? null,
      protocolVersion: announcement.protocolVersion,
      runtimeVersion: announcement.runtimeVersion,
      capabilities: JSON.stringify(announcement.capabilities),
      lastSeenAt: now,
      compatibilityError: compatibilityError(announcement),
      updatedAt: now,
    };
    if (existing) {
      const lastSequence = announcement.sequence === undefined ? existing.lastSequence : String(announcement.sequence);
      // Compare-and-set on the untrusted state: a claim that won the race keeps its trusted identity.
      const updated = await this.core.tables.controllers.update(
        { id: existing.id, trustState: 'untrusted' },
        { ...discovered, lastSequence },
      );
      return updated ? { ...existing, ...discovered, lastSequence } : null;
    }
    try {
      return await this.core.tables.controllers.insert({
        ...discovered,
        hardwareId: announcement.hardwareId,
        trustState: 'untrusted',
        name: null,
        // Unknown until a commissioning claim copies the model its delivery read from the controller.
        controllerModel: null,
        lastSequence: String(announcement.sequence ?? 0),
        lastHeartbeatAt: null,
        createdAt: now,
      });
    } catch (error) {
      if (error instanceof PluginStorageUniqueViolation) return 'raced';
      throw error;
    }
  }
}

function heartbeatMetadataChanged(controller: WagoController, heartbeat: WagoHeartbeat): boolean {
  return (
    controller.protocolVersion !== heartbeat.protocolVersion ||
    controller.runtimeVersion !== heartbeat.runtimeVersion ||
    controller.capabilities !== JSON.stringify(heartbeat.capabilities) ||
    controller.compatibilityError !== compatibilityError(heartbeat)
  );
}
