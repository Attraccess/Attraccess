import { ReleaseOutcome, ResourceType, SupervisionMode, type ReleaseDecision } from '@attraccess/application-models';
import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AttractapCardHandler } from '../../attractap/websockets/handlers/card/card.handler';
import { ReaderStartGate } from '../../attractap/websockets/handlers/session/reader-start-gate.service';
import { createPluginCardsContext } from '../../plugin-system/cards/plugin-cards-context';
import { PluginReadersService } from '../../plugin-system/readers/plugin-readers.service';
import { SupervisionService } from '../supervision/supervision.service';
import { PreStartService } from '../usage/pre-start/pre-start.service';
import { WebStartStepStore } from '../usage/pre-start/web-start-step.store';
import { UsageDoorActions } from '../usage/sessions/usage-door-actions';
import {
  arrangeIntroducedUser,
  runningSession,
  type InMemoryUsageScope,
} from '../usage/sessions/fixtures/arrangements.test-fixture';
import { usageInternals } from '../usage/sessions/fixtures/compose.test-fixture';
import { ResourceReleaseDecisionEvent } from './release-decision.event';
import { ReleaseDecisionService } from './release-decision.service';

/** Every attempt, on every path, ends in exactly one decision with the right reason. */
describe('release decisions per path', () => {
  let decided: ReleaseDecision[];
  let decisions: ReleaseDecisionService;

  beforeEach(() => {
    decided = [];
    const events = new EventEmitter2();
    events.on(ResourceReleaseDecisionEvent.EVENT_NAME, (event: ResourceReleaseDecisionEvent) =>
      decided.push(event.decision),
    );
    decisions = new ReleaseDecisionService(
      {
        increment: async () => true,
        list: async () => [],
        totals: async () => ({ granted: 0, denied: 0 }),
        deleteForResource: async () => undefined,
      },
      events,
    );
  });

  const outcomes = () => decided.map(({ outcome, reason, origin }) => [outcome, reason, origin]);
  const denied = (reason: string, origin = 'web') => [[ReleaseOutcome.DENIED, reason, origin]];
  const granted = (origin = 'web') => [[ReleaseOutcome.GRANTED, null, origin]];

  describe('starts and takeovers', () => {
    let scope: InMemoryUsageScope;
    const user = { id: 1, username: 'user' };

    const arrange = async (resource: Record<string, unknown> = {}) => {
      ({ scope } = await arrangeIntroducedUser(resource, user));
      Reflect.set(usageInternals(scope.service).starts, 'decisions', decisions);
      Reflect.set(Reflect.get(scope.service, 'doors') as UsageDoorActions, 'decisions', decisions);
      scope.retraining.isResourceIntroductionBlocked.mockResolvedValue(false);
    };

    it.each(['web', 'api', 'reader'] as const)('counts one granted start from %s', async (origin) => {
      await arrange();
      await scope.service.startSession(1, user, {}, { origin });
      expect(outcomes()).toEqual(granted(origin));
      expect(decided[0]).toMatchObject({ resourceId: 1, userId: 1 });
    });

    it('counts a supervised start as one supervision decision', async () => {
      await arrange({ supervisionMode: SupervisionMode.SUPERVISION_ALLOWED });
      scope.store.addUser({ id: 2, username: 'supervisor' });
      scope.introducers.isIntroducer.mockResolvedValue(true);
      await scope.service.startSession(1, user, {}, { supervisorUserId: 2 });
      expect(outcomes()).toEqual(granted('supervision'));
    });

    it('counts one granted takeover', async () => {
      await arrange({ allowTakeOver: true });
      runningSession(scope, { id: 50, userId: 9 });
      await scope.service.startSession(1, user, { forceTakeOver: true });
      expect(outcomes()).toEqual(granted());
    });

    const refusals: [string, string, () => Promise<void>][] = [
      [
        'no_introduction',
        'a missing introduction',
        async () => {
          await arrange();
          scope.introductions.hasValidIntroduction.mockResolvedValue(false);
        },
      ],
      [
        'retraining_required',
        'a blocked introduction',
        async () => {
          await arrange();
          scope.retraining.isResourceIntroductionBlocked.mockResolvedValue(true);
        },
      ],
      [
        'maintenance',
        'an active maintenance',
        async () => {
          await arrange();
          scope.maintenance.hasActiveMaintenance.mockResolvedValue(true);
          scope.maintenance.canManageMaintenance.mockResolvedValue(false);
        },
      ],
      [
        'out_of_order',
        'an unhealthy resource',
        async () => {
          await arrange();
          scope.health.isResourceUnhealthy.mockResolvedValue(true);
          scope.maintenance.canManageMaintenance.mockResolvedValue(false);
        },
      ],
      [
        'in_use',
        'a running session',
        async () => {
          await arrange();
          runningSession(scope, { id: 50, userId: 9 });
        },
      ],
      [
        'not_permitted',
        'a required supervisor',
        async () => {
          await arrange({ supervisionMode: SupervisionMode.SUPERVISION_REQUIRED });
        },
      ],
      [
        'other',
        'a resource that is not a machine',
        async () => {
          await arrange({ type: ResourceType.Door });
        },
      ],
    ];

    it.each(refusals)('counts one %s denial for %s', async (reason, _what, set) => {
      await set();
      await expect(scope.service.startSession(1, user, {})).rejects.toThrow();
      expect(outcomes()).toEqual(denied(reason));
    });

    describe('through the pre-start gate', () => {
      const gate = (outcome: unknown) => {
        const hooks = {
          hasPreStartHooks: () => true,
          runPreStart: jest.fn().mockResolvedValue(outcome),
        };
        const service = new PreStartService(
          scope.service,
          hooks as never,
          new WebStartStepStore({ record: async () => undefined } as never),
          { resolveLanguage: async () => 'en' } as never,
          decisions,
        );
        const attempt = async () => {
          const confirmedStepKeys = await service.gateHttp(1, user as never, {}, { origin: 'web' });
          await scope.service.startSession(1, user, {}, { origin: 'web', confirmedStepKeys });
        };
        return { service, attempt };
      };

      it('counts an attempt the precheck and the start both check once', async () => {
        await arrange();
        await gate({ decision: 'allow' }).attempt();
        expect(outcomes()).toEqual(granted());
      });

      it('counts a refusal of the precheck once', async () => {
        await arrange();
        runningSession(scope, { id: 50, userId: 9 });
        await expect(gate({ decision: 'allow' }).attempt()).rejects.toThrow();
        expect(outcomes()).toEqual(denied('in_use'));
      });

      it('counts a plugin block as plugin_blocked', async () => {
        await arrange();
        const block = { decision: 'block', plugin: 'reservations', reason: { code: 'R', title: 't', body: 'b' } };
        await expect(gate(block).attempt()).rejects.toThrow(ForbiddenException);
        expect(outcomes()).toEqual(denied('plugin_blocked'));
      });

      it('counts nothing for a plugin question the user does not answer', async () => {
        await arrange();
        const confirm = { decision: 'confirm', plugin: 'p', confirmation: { stepKey: 'k', title: 't', body: 'b' } };
        await expect(gate(confirm).attempt()).rejects.toThrow('A confirmation is required');
        expect(decided).toEqual([]);
      });

      it('counts a question nobody can answer at a supervision approval as plugin_blocked', async () => {
        await arrange({ supervisionMode: SupervisionMode.SUPERVISION_ALLOWED });
        scope.store.addUser({ id: 2, username: 'supervisor' });
        scope.introducers.isIntroducer.mockResolvedValue(true);
        const confirm = { decision: 'confirm', plugin: 'p', confirmation: { stepKey: 'k', title: 't', body: 'b' } };
        await expect(gate(confirm).service.gateSupervision(1, user as never, {}, 2)).rejects.toThrow();
        expect(outcomes()).toEqual(denied('plugin_blocked', 'supervision'));
      });

      it("counts the reader gate's own refusal of an expired step", async () => {
        await arrange();
        const readerGate = new ReaderStartGate(
          gate({ decision: 'allow' }).service,
          {} as never,
          { consumeStart: () => ({ error: 'STEP_EXPIRED' }) } as never,
          { current: () => ({ language: 'en' }) } as never,
          {} as never,
          {} as never,
          {} as never,
          {} as never,
          decisions,
        );
        await expect(
          readerGate.run({} as never, { user: user as never, resourceId: 1, stepId: 'x' }),
        ).resolves.toMatchObject({ kind: 'reply' });
        expect(outcomes()).toEqual(denied('plugin_blocked', 'reader'));
      });
    });

    describe('door releases', () => {
      it.each(['unlockDoor', 'unlatchDoor', 'openDoor'] as const)('counts a refused %s', async (action) => {
        await arrange({ type: ResourceType.Door });
        scope.introductions.hasValidIntroduction.mockResolvedValue(false);
        await expect(scope.service[action](1, user, 'reader')).rejects.toThrow();
        expect(outcomes()).toEqual(denied('no_introduction', 'reader'));
      });

      it('counts a released door once and a lock not at all', async () => {
        await arrange({ type: ResourceType.Door });
        await scope.service.unlockDoor(1, user);
        await scope.service.lockDoor(1, user);
        expect(outcomes()).toEqual(granted());
      });
    });
  });

  describe('supervision requests', () => {
    const setUp = () => {
      const service = new SupervisionService(
        {
          assertSupportsSupervision: async () => ({ id: 5 }),
          validateSupervisedStart: async () => undefined,
          startSession: async () => ({ id: 1 }),
        } as never,
        { getMany: async () => [{ userId: 2, user: {} }] } as never,
        { emitToSupervisor: () => undefined } as never,
        { record: async () => undefined } as never,
        { gateSupervision: async () => undefined } as never,
        undefined,
        decisions,
      );
      const request = () =>
        service.createReaderRequest({
          resourceId: 5,
          requester: { id: 1, username: 'requester' },
          dto: {},
          eligibleSupervisorIds: [2],
          callbacks: { onResolved: () => undefined, onFailed: () => undefined },
        });
      const expire = (id: string) => (service as unknown as { expire(id: string): Promise<void> }).expire(id);
      return { service, request, expire };
    };

    it('counts a rejection as not_permitted', async () => {
      const { service, request } = setUp();
      const { requestId } = await request();
      await service.reject(requestId, { id: 2, username: 'supervisor' });
      expect(outcomes()).toEqual(denied('not_permitted', 'supervision'));
    });

    it('counts an unanswered request once, and a cancelled one not at all', async () => {
      const { service, request, expire } = setUp();
      const cancelled = await request();
      await service.cancelReaderRequest(cancelled.requestId);
      await expire(cancelled.requestId);
      expect(decided).toEqual([]);

      const unanswered = await request();
      await expire(unanswered.requestId);
      await expire(unanswered.requestId);
      expect(outcomes()).toEqual(denied('not_permitted', 'supervision'));
    });

    it("counts the reader's own timeout, which arrives just before the deadline, as unanswered", async () => {
      const { service, request } = setUp();
      const { requestId, expiresAt } = await request();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(expiresAt.getTime() - 500);
      try {
        await service.cancelReaderRequest(requestId);
      } finally {
        clock.mockRestore();
      }
      expect(outcomes()).toEqual(denied('not_permitted', 'supervision'));
    });

    // The heuristic covers the last 3 s before the deadline only: an earlier cancel is the user walking away.
    it.each([
      [3_001, []],
      [3_000, denied('not_permitted', 'supervision')],
    ])('counts a reader cancel %i ms before the deadline as %j', async (lead, expected) => {
      const { service, request } = setUp();
      const { requestId, expiresAt } = await request();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(expiresAt.getTime() - lead);
      try {
        await service.cancelReaderRequest(requestId);
      } finally {
        clock.mockRestore();
      }
      // The decision is counted without being awaited: let it land before looking.
      await new Promise((resolve) => setImmediate(resolve));
      expect(outcomes()).toEqual(expected);
    });

    it("leaves the decision to the reader's own start of the request", async () => {
      const { service, request, expire } = setUp();
      const { requestId } = await request();
      await service.markStartAttempted(requestId);
      await expire(requestId);
      expect(decided).toEqual([]);
    });
  });

  describe('readers', () => {
    const pluginReaders = (reader: unknown) =>
      new PluginReadersService(
        {
          find: async () => reader,
          findResource: async () => ({ id: 3, name: 'Door', type: ResourceType.Door, accessOnly: true }),
          findCardOwner: async () => ({ id: 4, username: 'u', isDisabled: true }),
        } as never,
        {} as never,
        { record: async () => undefined } as never,
        {
          consume: () => ({ pluginId: 'acme', device: 'd', cardId: 1, userId: 4 }),
          isExpired: () => false,
        } as never,
        decisions,
      );
    const reader = {
      id: 1,
      deviceId: 'd',
      name: 'r',
      resourceId: 3,
      capabilities: { resourceTypes: ['door'], actions: ['open'] },
    };

    it('counts a tap refused before the door action', async () => {
      await expect(pluginReaders(reader).tap('acme', 'd', 'handle')).resolves.toMatchObject({ ok: false });
      expect(outcomes()).toEqual(denied('not_permitted', 'plugin_reader'));
    });

    it('counts an unknown card on a plugin reader with a resource', async () => {
      const service = pluginReaders(reader);
      const cards = createPluginCardsContext(
        'acme',
        () => ({ verifyPluginCard: async () => ({ ok: false, reason: 'CARD_NOT_FOUND' }) }) as never,
        undefined,
        (device) => service.countUnknownCard('acme', device),
      );
      await cards.authenticate({ uid: '04aa', device: 'd', channel: { exchange: async () => Buffer.alloc(0) } });
      expect(outcomes()).toEqual(denied('unknown_card', 'plugin_reader'));
      expect(decided[0].userId).toBeNull();
    });

    it('counts nothing for an unknown card on a plugin reader without a resource', async () => {
      await pluginReaders({ ...reader, resourceId: null }).countUnknownCard('acme', 'd');
      expect(decided).toEqual([]);
    });

    it("counts an unknown card tapped for one of the Attractap reader's resources only", async () => {
      const handler = new AttractapCardHandler();
      Object.assign(handler, {
        metricsService: { attractapNfcTapsTotal: { inc: () => undefined } },
        cardOperations: { verifyCard: async () => ({ ok: false, error: 'CARD_NOT_FOUND' }) },
        attractapService: { findReaderById: async () => ({ id: 1, resources: [{ id: 3 }] }) },
        formsHandler: { endReaderForms: () => undefined },
        releaseDecisions: decisions,
      });
      const socket = { readerId: 1, state: {}, sendMessage: async () => true } as never;
      await handler.handleCardTap(socket, { uid: '04aa' } as never, 3);
      await handler.handleCardTap(socket, { uid: '04aa' } as never, 99);
      expect(outcomes()).toEqual(denied('unknown_card', 'reader'));
    });
  });

  it('never fails an attempt that cannot be counted, and counts nothing for a missing resource', async () => {
    const events = new EventEmitter2();
    const emit = jest.spyOn(events, 'emit');
    const increment = jest.fn().mockRejectedValueOnce(new ServiceUnavailableException()).mockResolvedValue(false);
    const service = new ReleaseDecisionService({ increment } as never, events);
    await service.granted({ resourceId: 1, userId: 1, origin: 'web' });
    await service.granted({ resourceId: 999, userId: 1, origin: 'web' });
    expect(emit).not.toHaveBeenCalled();
  });
});
