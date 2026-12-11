import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { map } from 'rxjs';
import { relayIdSchema } from '../commissioning/schemas';
import { MATTER_OPERATIONS } from '../permissions';
import { PLUGIN_CONTEXT } from '../plugin-context';
import type { RelayDownstream } from './browser-relay';
import { MatterBleService } from './service';

/**
 * The browser relay's downstream live topic. The topic is per relay id and the relay is bound to the user who started
 * the commissioning, so another user can neither subscribe nor attach. Every subscription and lease renewal is
 * authorized again; a logout or a closed tab ends the subscription and, through missed heartbeats, the relay.
 */
@Injectable()
export class MatterBleRelayTopics implements OnModuleInit, OnModuleDestroy {
  private unregister: (() => void) | undefined;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterBleService) private readonly ble: MatterBleService,
  ) {}

  onModuleInit(): void {
    const live = this.context.liveUpdates;
    if (!live) return;
    this.unregister = live.register<RelayDownstream>({
      topic: 'ble-relay',
      identifier: 'required',
      authorize: ({ identifier }, user) => {
        if (!MATTER_OPERATIONS.liveBluetoothRelay.every((key) => user.effectivePermissions?.has(key))) {
          throw new ForbiddenException();
        }
        if (!relayIdSchema.safeParse(identifier).success) throw new NotFoundException();
        // Throws for an unknown relay and for another user's relay.
        this.ble.relay(identifier as string, user.id);
      },
      source: ({ identifier }) => this.ble.downstream(identifier as string).topic.pipe(map((data) => ({ data }))),
    });
  }

  onModuleDestroy(): void {
    this.unregister?.();
    this.unregister = undefined;
  }
}
