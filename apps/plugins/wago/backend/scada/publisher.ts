import type {
  PluginContext,
  PluginScadaDefinition,
  PluginScadaTarget,
  PluginScadaValue,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { PLUGIN_CONTEXT } from '../controllers/model';
import { WagoService } from '../controllers/service';
import { findWagoFlowNodes } from '../devices/flow-nodes';
import { wagoScadaPublications, type WagoScadaPublication } from './publications';

/** Connectivity changes with time (a heartbeat going stale), so the state is looked at rather than waited for. */
const PUBLISH_EVERY_MS = 5_000;
/** Unchanged targets are written again this often, in case another API instance or a restart changed them. */
const REFRESH_EVERY_MS = 60_000;

const targetKey = (target: PluginScadaTarget): string => JSON.stringify(target);

/**
 * Publishes the CC100 controllers to the SCADA feed (`context.scada`): one device per controller, and on every
 * resource a controller drives whether that controller is online.
 */
@Injectable()
export class WagoScadaPublisher implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  /** What was last written, by target. Null until the targets of earlier runs were read. */
  private published: Map<string, { target: PluginScadaTarget; signature: string }> | null = null;
  private refreshedAt = 0;
  private failing = false;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(WagoService) private readonly wago: WagoService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.publish(), PUBLISH_EVERY_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async publish(now: number = Date.now()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.write(now);
      this.failing = false;
    } catch (error) {
      // Logged once per outage; the next round tries again.
      if (!this.failing) this.context.logger.warn(`Could not publish WAGO data to SCADA: ${String(error)}`);
      this.failing = true;
    } finally {
      this.running = false;
    }
  }

  private async write(now: number): Promise<void> {
    const scada = this.context.scada;
    if (!scada) return;
    const publications = wagoScadaPublications(await this.wago.list(), await findWagoFlowNodes(this.context));
    this.published ??= new Map((await scada.list()).map((target) => [targetKey(target), { target, signature: '' }]));
    const refresh = now - this.refreshedAt >= REFRESH_EVERY_MS;
    const wanted = new Set<string>();
    for (const publication of publications) {
      const key = targetKey(publication.target);
      wanted.add(key);
      const signature = JSON.stringify(publication);
      if (!refresh && this.published.get(key)?.signature === signature) continue;
      await this.writeOne(publication);
      this.published.set(key, { target: publication.target, signature });
    }
    for (const [key, { target }] of this.published) {
      if (wanted.has(key)) continue;
      await scada.remove(target);
      this.published.delete(key);
    }
    if (refresh) this.refreshedAt = now;
  }

  private async writeOne({ target, metrics, values }: WagoScadaPublication): Promise<void> {
    const definition: PluginScadaDefinition = { target, metrics };
    await this.context.scada?.define(definition);
    await this.context.scada?.set(target, values as Record<string, PluginScadaValue>);
  }
}
