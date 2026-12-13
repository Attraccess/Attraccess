import type {
  PreStartContext,
  ReaderSlotContribution,
  ReaderUiActionContext,
  ReaderUiActionResult,
  ReaderUiContext,
  ReaderUiProvider,
  PreStartResult,
  SessionEndContext,
  SessionEndResult,
  StartBlockedContext,
  StartBlockedState,
  StartCapacityContext,
  StartCapacityHook,
  StartCapacityResult,
} from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';

const logger = new Logger('ReservationsHooks');

/** The services the host-called hooks delegate to; `deadline` is an epoch-ms bound for their waits. */
export interface HookServices {
  preStart: {
    evaluate(ctx: PreStartContext, deadline?: number): Promise<PreStartResult>;
    evaluateStartBlocked(ctx: StartBlockedContext, deadline?: number): Promise<StartBlockedState | null>;
  };
  /** Optional so a partial publication (tests, older wiring) simply holds no slots. */
  startCapacity?: { evaluate(ctx: StartCapacityContext, deadline?: number): Promise<StartCapacityResult> };
  sessionEnd: { evaluate(ctx: SessionEndContext, deadline?: number): Promise<SessionEndResult> };
  readerUi: {
    getSlotContributions(ctx: ReaderUiContext, deadline?: number): Promise<ReaderSlotContribution[]>;
    getTimeZone(ctx: { readerId: number; resourceId: number }, deadline?: number): Promise<string | undefined>;
  };
  /** Screens and buttons on readers; optional like `startCapacity`. */
  readerScreens?: {
    getActions(ctx: ReaderUiContext): Promise<ReaderSlotContribution | null>;
    onAction(ctx: ReaderUiActionContext): Promise<ReaderUiActionResult>;
    /** Asks the host to read the resource's contributions again. */
    refresh(resourceId: number): void;
  };
}

/**
 * Total time a hook call may spend WAITING (module boot, then settings cache warm-up). One budget for
 * both, well under the host's 1.5 s hook timeout, so the remaining work (one indexed query) still fits.
 */
export const HOOK_BUDGET_MS = 1200;

/** Epoch-ms deadline for a hook call starting now. */
export const hookDeadline = (): number => Date.now() + HOOK_BUDGET_MS;

/** Awaits `work`, rejecting with `message` once `deadline` (epoch ms) has passed. */
export async function waitUntil<T>(work: Promise<T>, deadline: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The host calls `preStartHook` / `sessionEndHook` as plain functions of the plugin object, with a
 * context that carries no services. The Nest module therefore publishes its services here when it
 * initialises (and withdraws them on destroy); the hooks resolve them lazily.
 *
 * Module-level state is safe: the host loads one instance of this plugin per process.
 */
let current: HookServices | null = null;
let notifyReady: (() => void) | null = null;
let ready: Promise<void> | null = null;

function readyPromise(): Promise<void> {
  ready ??= new Promise<void>((resolve) => {
    notifyReady = resolve;
  });
  return ready;
}

export function publishHookServices(services: HookServices | null): void {
  current = services;
  if (services) {
    readyPromise();
    notifyReady?.();
  } else {
    ready = null;
    notifyReady = null;
  }
}

const NOT_READY = 'The reservations plugin is not ready yet';

/** Resolves the services, waiting until `deadline` (epoch ms) for a module that is still booting. */
export async function resolveHookServices(deadline = hookDeadline()): Promise<HookServices> {
  if (current) return current;
  await waitUntil(readyPromise(), deadline, NOT_READY).catch(() => undefined);
  if (!current) throw new Error(NOT_READY);
  return current;
}

/**
 * `PluginBackendModule.preStartHook`. Waiting for the module and for the settings cache share one
 * HOOK_BUDGET_MS deadline; past it the hook throws and the host applies its failure policy.
 */
export async function preStartHook(ctx: PreStartContext): Promise<PreStartResult> {
  const deadline = hookDeadline();
  return (await resolveHookServices(deadline)).preStart.evaluate(ctx, deadline);
}

/** `PluginBackendModule.sessionEndHook` (same shared deadline). */
export async function sessionEndHook(ctx: SessionEndContext): Promise<SessionEndResult> {
  const deadline = hookDeadline();
  return (await resolveHookServices(deadline)).sessionEnd.evaluate(ctx, deadline);
}

/** `PluginBackendModule.startBlockedQuery`: the UI-facing twin of the pre-start block (same shared deadline). */
export async function startBlockedQuery(ctx: StartBlockedContext): Promise<StartBlockedState | null> {
  const deadline = hookDeadline();
  return (await resolveHookServices(deadline)).preStart.evaluateStartBlocked(ctx, deadline);
}

/** `PluginBackendModule.startCapacityHook`: the atomic held-slot answer inside the host's start transaction. */
export const startCapacityHook: StartCapacityHook = async (ctx) => {
  const deadline = hookDeadline();
  const { startCapacity } = await resolveHookServices(deadline);
  return startCapacity ? startCapacity.evaluate(ctx, deadline) : { heldSlots: 0 };
};

/** Buttons that came too late once: asked for again when they are ready, but only once until one is in time. */
const late = new Set<string>();

/**
 * The buttons of a signed-in person. They need far more lookups than the texts, so a slow or failed answer only costs
 * the buttons, never the texts next to them.
 */
async function actionsInTime(
  ctx: ReaderUiContext,
  screens: NonNullable<HookServices['readerScreens']>,
  deadline: number,
): Promise<ReaderSlotContribution | null> {
  const key = `${ctx.readerId}:${ctx.resourceId}:${ctx.userId}`;
  const work = screens.getActions(ctx);
  try {
    const actions = await waitUntil(work, deadline, 'the booking buttons are not ready in time');
    late.delete(key);
    return actions;
  } catch (error) {
    logger.warn(`Reader buttons of resource ${ctx.resourceId}: ${error instanceof Error ? error.message : error}`);
    if (!late.has(key)) {
      late.add(key);
      void work.then(
        () => screens.refresh(ctx.resourceId),
        // Nothing to ask for again now; the next slow answer still may.
        () => late.delete(key),
      );
    }
    return null;
  }
}

/** `PluginBackendModule.readerUi`: slot contributions for Attractap readers (same shared deadline). */
export const readerUiProvider: ReaderUiProvider = {
  async getSlotContributions(ctx: ReaderUiContext): Promise<ReaderSlotContribution[]> {
    const deadline = hookDeadline();
    const { readerUi, readerScreens } = await resolveHookServices(deadline);
    const [texts, actions] = await Promise.all([
      readerUi.getSlotContributions(ctx, deadline),
      readerScreens ? actionsInTime(ctx, readerScreens, deadline) : null,
    ]);
    return actions ? [...texts, actions] : texts;
  },
  async getTimeZone(ctx: { readerId: number; resourceId: number }): Promise<string | undefined> {
    const deadline = hookDeadline();
    return (await resolveHookServices(deadline)).readerUi.getTimeZone(ctx, deadline);
  },
  async onAction(ctx: ReaderUiActionContext): Promise<ReaderUiActionResult> {
    const { readerScreens } = await resolveHookServices();
    return readerScreens ? readerScreens.onAction(ctx) : { close: true };
  },
};
