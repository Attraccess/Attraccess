// Carries out filament, movement and temperature commands on Klipper. Its answer to a script comes when the script is
// done, which for a change of filament takes minutes: then the command counts as sent and the snapshot tells the rest.
import {
  PrinterError,
  type Capability,
  type CommandResult,
  type FilamentOperation,
  type FilamentProblem,
  type FilamentState,
  type HandlingCommand,
  type MaterialSlot,
} from '../contract';
import { commandFailure } from '../shared/http';
import { asNumber, asObject, asText } from '../shared/values';
import type { ObjectStatus } from './api-types';
import { changerOf, isMapped, type Changer, type ChangerSlot } from './changer';
import type { MoonrakerClient } from './client';
import {
  LOAD_MACRO,
  loadScript,
  mapScript,
  RESTORE,
  simpleScript,
  slotScript,
  UNLOAD_MACRO,
  unloadScript,
} from './scripts';

const NOT_DONE = {
  en: 'That did not work. Look at the printer for the reason, then try again.',
  de: 'Das hat nicht geklappt. Sehen Sie am Drucker nach dem Grund und versuchen Sie es dann erneut.',
};
const NOT_KNOWN = {
  en: 'The printer did not say whether that worked. Look at the printer.',
  de: 'Der Drucker hat nicht gemeldet, ob das geklappt hat. Sehen Sie am Drucker nach.',
};
/** A change of filament with heating and purging. */
const LONG_MS = 10 * 60_000;
/** 50 mm of filament at 5 mm/s, and waiting for what still moves. */
const MOVE_MS = 30_000;
/** Within this time a refusal still reaches the person who asked. */
const ANSWER_MS = 3000;

const EXTRUDER = /^extruder\d*$/;
const BED = 'heater_bed';

export type MaxTemperatures = { nozzle: number | null; bed: number | null };

interface Host {
  objects(): ObjectStatus;
  loaded(): readonly string[];
  /** Tells the snapshot's readers that something changed here. */
  changed(): void;
}

const scriptPath = (script: string): string => `/printer/gcode/script?script=${encodeURIComponent(script)}`;

export class KlipperHandling {
  private running: FilamentOperation | null = null;
  private failed: FilamentProblem | null = null;
  /** The highest temperature per heater, by its section in Klipper's configuration. */
  private limits = new Map<string, number>();

  constructor(
    private readonly client: MoonrakerClient,
    private readonly host: Host,
    private readonly timeoutMs: number,
  ) {}

  /** The configured limits; without them the general ones hold and Klipper refuses the rest. */
  async loadLimits(): Promise<void> {
    const answer = await this.client
      .get<{ status?: Record<string, unknown> }>('/printer/objects/query?configfile=settings')
      .catch(() => null);
    const settings = asObject(asObject(asObject(answer?.status)?.['configfile'])?.['settings']) ?? {};
    this.limits = new Map(
      Object.entries(settings).flatMap(([section, values]) => {
        const max = EXTRUDER.test(section) || section === BED ? asNumber(asObject(values)?.['max_temp']) : null;
        return max === null ? [] : [[section, max] as const];
      }),
    );
  }

  private extruder(): string {
    const name = asText(this.host.objects().toolhead?.extruder, 40) ?? '';
    return EXTRUDER.test(name) ? name : 'extruder';
  }

  maxTemperatures(): MaxTemperatures {
    return { nozzle: this.limits.get(this.extruder()) ?? null, bed: this.limits.get(BED) ?? null };
  }

  homed(): boolean | null {
    const axes = this.host.objects().toolhead?.homed_axes;
    return typeof axes === 'string' ? ['x', 'y', 'z'].every((axis) => axes.toLowerCase().includes(axis)) : null;
  }

  private changer(): Changer | null {
    return changerOf(this.host.objects());
  }

  materials(): MaterialSlot[] {
    return this.changer()?.slots.map(({ slot }) => slot) ?? [];
  }

  state(): FilamentState {
    const changer = this.changer();
    return {
      // The changer names the slot it is at, which during a change is the old one for a while.
      operation: changer?.operation ? { ...changer.operation, ...this.asked() } : this.running,
      changers: [],
      problem: changer?.problem ?? this.failed,
    };
  }

  /** A change of filament that did not work is no news any more when the printer begins to print. */
  forgetFailure(): void {
    this.failed = null;
  }

  private asked(): { slot: number } | null {
    return this.running && this.running.slot !== null ? { slot: this.running.slot } : null;
  }

  capabilities(): Capability[] {
    const changer = this.changer();
    const objects = this.host.loaded().map((name) => name.toUpperCase());
    const hasMacros = [LOAD_MACRO, UNLOAD_MACRO].every((name) => objects.includes(`GCODE_MACRO ${name}`));
    return [
      ...(changer ? (['load', 'slot-settings'] as const) : hasMacros ? (['load'] as const) : []),
      ...(changer && changer.slots.length > 1 ? (['materials'] as const) : []),
      'move',
      ...(this.host.objects().extruder ? (['extrude', 'nozzle-heat'] as const) : []),
      ...(this.host.objects().heater_bed ? (['bed-heat'] as const) : []),
    ];
  }

  private slotOf(slot: number | null): (ChangerSlot & { kind: Changer['kind'] }) | null {
    const changer = this.changer();
    const found = changer?.slots.find((item) => item.slot.slot === slot);
    return changer && found ? { ...found, kind: changer.kind } : null;
  }

  async execute(command: HandlingCommand): Promise<CommandResult> {
    switch (command.type) {
      case 'home':
        return this.long('G28', { step: 'homing', slot: null }, () => this.homed() !== false);
      case 'load': {
        const target = this.slotOf(command.slot);
        if (!target && (command.slot !== null || this.changer())) return { outcome: 'refused', reason: 'invalid' };
        return this.long(
          target ? loadScript(target.kind, target.address) : LOAD_MACRO,
          { step: 'working', slot: command.slot },
          () => !target || this.slotOf(command.slot)?.slot.active === true,
        );
      }
      case 'unload':
        return this.long(
          unloadScript(this.changer()?.kind ?? null),
          { step: 'working', slot: this.materials().find((slot) => slot.active)?.slot ?? null },
          () => !this.materials().some((slot) => slot.active),
        );
      case 'slot': {
        const target = this.slotOf(command.slot);
        const script = target && slotScript(target.kind, target.address, command.material, command.color);
        return script ? this.short(script) : { outcome: 'refused', reason: 'invalid' };
      }
      case 'extrude':
      case 'move':
        return this.moving(simpleScript(command, this.extruder()));
      case 'temperature':
        return this.short(simpleScript(command, this.extruder()));
      default:
        return { outcome: 'refused', reason: 'not_supported' };
    }
  }

  private async short(script: string): Promise<CommandResult> {
    this.failed = null;
    try {
      await this.client.post(scriptPath(script), this.timeoutMs);
      return { outcome: 'confirmed' };
    } catch (error) {
      return commandFailure(error);
    }
  }

  /**
   * Klipper carries out one script after the other. A movement that waits behind another one is not confirmed in time
   * and comes all the same, so the printer counts as busy until then: no second one must queue up behind it.
   */
  private async moving(script: string): Promise<CommandResult> {
    if (this.running) return { outcome: 'refused', reason: 'busy' };
    this.failed = null;
    let isLate = false;
    const work = this.client
      .postSlowly(scriptPath(script), LONG_MS)
      .then((): CommandResult => ({ outcome: 'confirmed' }))
      .catch(async (error): Promise<CommandResult> => {
        const result = commandFailure(error);
        // A script that broke off left relative positioning on.
        if (result.outcome === 'rejected') await this.client.post(scriptPath(RESTORE)).catch(() => undefined);
        return result;
      })
      .finally(() => {
        if (!isLate) return;
        this.running = null;
        this.host.changed();
      });
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<CommandResult>((resolve) => {
      timer = setTimeout(
        () => {
          isLate = true;
          this.running = { step: 'working', slot: null };
          this.host.changed();
          resolve({ outcome: 'unconfirmed' });
        },
        Math.min(MOVE_MS, 4 * this.timeoutMs),
      );
    });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  }

  /**
   * `reached` says afterwards whether it worked: changers log their errors and still answer that all is well.
   */
  private async long(script: string, operation: FilamentOperation, reached: () => boolean): Promise<CommandResult> {
    if (this.running) return { outcome: 'refused', reason: 'busy' };
    this.failed = null;
    this.running = operation;
    this.host.changed();
    let late = false;
    const work = this.client
      .postSlowly(scriptPath(script), LONG_MS)
      .then(() => this.settled(reached))
      .then((done): CommandResult => (done ? { outcome: 'confirmed' } : { outcome: 'rejected', reason: 'not_done' }))
      .catch(commandFailure)
      .then((result) => {
        this.running = null;
        if (late && result.outcome !== 'confirmed') {
          const advice = result.outcome === 'rejected' ? NOT_DONE : NOT_KNOWN;
          this.failed = { code: 'failed', text: null, advice, answers: [] };
        }
        this.host.changed();
        return result;
      });
    let timer: NodeJS.Timeout | undefined;
    const answer = new Promise<CommandResult>((resolve) => {
      timer = setTimeout(
        () => {
          late = true;
          resolve({ outcome: 'sent' });
        },
        Math.min(ANSWER_MS, this.timeoutMs / 2),
      );
    });
    return Promise.race([work, answer]).finally(() => clearTimeout(timer));
  }

  /** The status follows the answer by a moment. */
  private async settled(reached: () => boolean): Promise<boolean> {
    for (let tries = 0; tries < 10 && !reached(); tries++) await new Promise((resolve) => setTimeout(resolve, 100));
    return reached();
  }

  /**
   * Tells the changer which slot each tool of the file uses, and reads back whether it took it. Throws when it did not.
   */
  async map(mapping: readonly number[]): Promise<void> {
    const wanted = mapping.flatMap((slot, tool) => (slot < 0 ? [] : [{ tool, target: this.slotOf(slot) }]));
    const targets = wanted.map(({ target }) => target?.address);
    const kind = this.changer()?.kind;
    if (!kind || targets.includes(undefined)) throw new PrinterError('invalid');
    // An AFC lane has one tool.
    if (kind === 'afc' && new Set(targets).size !== targets.length) throw new PrinterError('not_supported');
    for (const { tool, target } of wanted)
      await this.client.post(scriptPath(mapScript(kind, tool, (target as ChangerSlot).address)), this.timeoutMs);
    const names = Object.keys(this.host.objects()).filter(
      (name) => name === 'mmu' || /^AFC_(stepper|lane) /.test(name),
    );
    const query = names.map((name) => `${encodeURIComponent(name)}=${name === 'mmu' ? 'ttg_map' : 'map'}`).join('&');
    const answer = await this.client.get<{ status?: ObjectStatus }>(`/printer/objects/query?${query}`);
    const now = answer?.status ?? {};
    if (!wanted.every(({ tool, target }) => isMapped(now, kind, tool, (target as ChangerSlot).address)))
      throw new PrinterError('rejected');
  }
}
