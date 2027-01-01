// Slicing settings of the printers and the imported OrcaSlicer profiles.
import { Inject, Injectable } from '@nestjs/common';
import type { MachineProfileInfo, ProfileKind, ProfileSelection, ProfileValues } from '@attraccess/slicer-contract';
import { MAX_PROFILE_BYTES } from '../../shared/slicer/limits';
import type { PrinterLimits } from '../../shared/slicer/options';
import {
  profileKey,
  QUALITIES,
  type BuildVolume,
  type ProfileRef,
  type Quality,
  type SlicingSetup,
} from '../../shared/slicer/types';
import { PRINTERS_CLOCK, type Clock } from '../constants';
import { PrinterFailure } from '../control/failure';
import { PrinterStore } from '../printers/store';
import type { PrinterRow, PrinterSlicingRow, SlicerProfileRow } from '../storage';
import { SlicerClient, SlicerError } from './client';
import {
  builtinProfiles,
  filamentName,
  importedProfiles,
  infoOf,
  type BuiltinProfiles,
  type ListedFilament,
  type ListedProcess,
} from './offered';
import { first, kindOf, limitsOfMachine, list, number, requireOneNozzle, volumeOf } from './profile-values';
import { checkedSetup } from './setup';

/** What a printer profile says of a nozzle; kept so the editor works while the slicer is unreachable. */
export interface NozzleCache {
  name: string;
  diameter: number;
  volume: BuildVolume;
  limits: PrinterLimits;
  /** Keys of the filaments it names as its usual ones. */
  usualFilaments: string[];
  /** The printing profile it names as its usual one. */
  standardProcess: string | null;
  /** The built-in printer profile it is or inherits from, and the name of an own one. */
  system: string;
  own: string;
  vendor: string | null;
}

/** By the key of the nozzle. */
export type MachineCache = Record<string, NozzleCache>;

/** All a slice for one nozzle can be made with. */
export interface NozzleOffer {
  key: string;
  cache: NozzleCache;
  qualities: Record<Quality, string>;
  processes: ListedProcess[];
  filaments: ListedFilament[];
}

export interface SlicingInput {
  membersMaySlice?: boolean;
  membersAdvanced?: boolean;
  setup?: SlicingSetup | null;
}

/** OrcaSlicer's profiles change with its version; they are read again after this time. */
const FRESH_MS = 6 * 60 * 60 * 1000;
/** How long imported profiles that could not be read are left alone. */
const RETRY_MS = 5 * 60 * 1000;
/** A sidecar from before contract 1.1 is asked for each profile, this many at once. */
const PARALLEL = 8;

const normalise = (model: string) => model.toLowerCase().replace(/bambu lab|original prusa|[^a-z0-9+]/g, '');

/** The built-in profile for a known model with the usual 0.4 mm nozzle. */
export function suggestMachine(model: string | null, machines: MachineProfileInfo[]): MachineProfileInfo | null {
  if (!model) return null;
  const wanted = normalise(model);
  return machines.find((item) => item.nozzle === 0.4 && normalise(item.model) === wanted) ?? null;
}

export const qualitiesOf = (processes: Record<Quality, ProfileRef>): Record<Quality, string> => ({
  fine: profileKey(processes.fine),
  standard: profileKey(processes.standard),
  fast: profileKey(processes.fast),
});

@Injectable()
export class SlicerProfiles {
  /** Built-in profiles that are being read right now. */
  private readonly reading = new Map<string, Promise<BuiltinProfiles>>();
  /** The imported profiles that are being read right now, and when that was last tried. */
  private readingImported: Promise<void> | null = null;
  private triedImported = -Infinity;

  constructor(
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(SlicerClient) private readonly client: SlicerClient,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  of(printerId: number): Promise<PrinterSlicingRow | null> {
    return this.store.tables.printerSlicing.get(printerId);
  }

  imported(): Promise<SlicerProfileRow[]> {
    return this.store.tables.slicerProfiles.find({ orderBy: [{ field: 'name' }], limit: 500 });
  }

  /** Stores an OrcaSlicer profile a manager exported. */
  async import(text: string): Promise<SlicerProfileRow> {
    const invalid = () => new PrinterFailure('profile_invalid');
    if (Buffer.byteLength(text) > MAX_PROFILE_BYTES) throw invalid();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw invalid();
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalid();
    const content = { ...(parsed as Record<string, unknown>) };
    const kind = kindOf(content);
    const name = typeof content['name'] === 'string' ? content['name'].trim().slice(0, 200) : '';
    if (!kind || !name) throw invalid();
    delete content['post_process'];
    const values = await this.readUsable(kind, name, content);
    return this.store.tables.slicerProfiles.insert({ kind, name, content, info: values ? infoOf(values) : null });
  }

  /** What the slicer makes of it, or null when it cannot be asked. Refuses what could never be sliced with. */
  private async readUsable(
    kind: ProfileKind,
    name: string,
    content: Record<string, unknown>,
  ): Promise<ProfileValues | null> {
    let values: ProfileValues | undefined;
    try {
      values = (await this.client.resolve({ [kind]: { content } }))[kind];
    } catch (error) {
      if (!(error instanceof SlicerError)) throw error;
      if (error.problem === 'unknown_profile') throw new PrinterFailure('profile_parent_unknown', { name });
      return null;
    }
    if (values && kind === 'machine') {
      volumeOf(values);
      requireOneNozzle(values);
    }
    return values ?? null;
  }

  async removeImported(id: number): Promise<SlicerProfileRow> {
    const profile = await this.store.tables.slicerProfiles.get(id);
    if (!profile) throw new PrinterFailure('profile_missing');
    await this.store.tables.slicerProfiles.delete({ id });
    return profile;
  }

  /** What the sidecar has to be told to use this profile. */
  async selection(kind: ProfileKind, ref: ProfileRef): Promise<ProfileSelection> {
    if (ref.source === 'builtin') return { vendor: ref.vendor, name: ref.name };
    const row = await this.store.tables.slicerProfiles.get(ref.id);
    if (!row || row.kind !== kind) throw new PrinterFailure('profile_unknown');
    return { content: row.content as Record<string, unknown> };
  }

  private async resolved(kind: ProfileKind, ref: ProfileRef): Promise<ProfileValues> {
    const selection = await this.selection(kind, ref);
    const answer = await this.client.resolve({ [kind]: selection }).catch((error: unknown) => {
      const orphan = error instanceof SlicerError && error.problem === 'unknown_profile' && selection.content;
      if (!orphan) throw error;
      throw new PrinterFailure('profile_parent_unknown', { name: String(selection.content?.['name'] ?? '') });
    });
    const values = answer[kind];
    if (!values) throw new PrinterFailure('profile_unknown');
    return values;
  }

  /* ----- the profiles that come with OrcaSlicer ----- */

  /** Asks the slicer what its profiles for a printer say, and keeps the answer for all printers of that kind. */
  private read(vendor: string, machine: string): Promise<BuiltinProfiles> {
    const key = `${vendor}/${machine}`;
    let reading = this.reading.get(key);
    if (!reading) {
      reading = this.ask(vendor, machine).finally(() => this.reading.delete(key));
      this.reading.set(key, reading);
    }
    return reading;
  }

  private async ask(vendor: string, machine: string): Promise<BuiltinProfiles> {
    const options = await this.client.options(vendor, machine);
    for (const kind of ['process', 'filament'] as const) {
      const unread = (kind === 'process' ? options.processes : options.filaments).filter((item) => !item.values);
      for (let at = 0; at < unread.length; at += PARALLEL)
        await Promise.all(
          unread.slice(at, at + PARALLEL).map(async (item) => {
            item.values = await this.resolved(kind, { source: 'builtin', vendor, name: item.name });
          }),
        );
    }
    const profiles = builtinProfiles(vendor, options);
    const row = { key: `${vendor}/${machine}`, profiles, fetchedAt: this.clock() };
    await this.store.tables.slicerMachines.upsert(row, { conflictOn: ['key'] });
    return profiles;
  }

  /** What is kept of them; when that is old, the slicer is asked again in the background. */
  private async builtin({ vendor, system }: NozzleCache): Promise<BuiltinProfiles> {
    if (!vendor) return { processes: [], filaments: [] };
    const row = await this.store.tables.slicerMachines.get(`${vendor}/${system}`);
    if (!row) return this.read(vendor, system);
    if (this.clock().getTime() - row.fetchedAt.getTime() > FRESH_MS)
      void this.read(vendor, system).catch(() => undefined);
    return row.profiles as BuiltinProfiles;
  }

  /** Reads what the slicer could not be asked about when it was imported; gives up when it still cannot be. */
  private async readUnread(rows: readonly SlicerProfileRow[]): Promise<void> {
    let isAway = false;
    for (let at = 0; at < rows.length && !isAway; at += PARALLEL)
      await Promise.all(
        rows.slice(at, at + PARALLEL).map(async ({ id, kind }) => {
          try {
            const info = infoOf(await this.resolved(kind as ProfileKind, { source: 'imported', id }));
            await this.store.tables.slicerProfiles.update({ id }, { info });
          } catch (error) {
            // Anything else is about this profile alone.
            isAway ||= error instanceof SlicerError;
          }
        }),
      );
  }

  /**
   * The imported profiles. Those not read yet are read behind the back of whoever edits a file, who must not wait for a
   * slicer that is away; `wait`: a manager chooses from them now.
   */
  private async readImported(wait: boolean): Promise<SlicerProfileRow[]> {
    const rows = await this.imported();
    const unread = rows.filter((row) => !row.info && row.kind !== 'machine');
    if (unread.length === 0) return rows;
    const now = this.clock().getTime();
    if (!this.readingImported && (wait || now - this.triedImported > RETRY_MS)) {
      this.triedImported = now;
      this.readingImported = this.readUnread(unread).finally(() => (this.readingImported = null));
    }
    if (!wait) return rows;
    await this.readingImported;
    return this.imported();
  }

  /** What people may slice with on one nozzle. */
  async offer(setup: SlicingSetup, machine: MachineCache, key: string, wait = false): Promise<NozzleOffer> {
    const nozzle = setup.nozzles.find((item) => profileKey(item.machine) === key);
    const cache = machine[key];
    if (!nozzle || !cache) throw new PrinterFailure('nozzle_gone');
    const [builtin, own] = [await this.builtin(cache), importedProfiles(await this.readImported(wait), cache)];
    const isOffered = ({ key: name }: ListedFilament) => !setup.filaments || setup.filaments.includes(name);
    return {
      key,
      cache,
      qualities: qualitiesOf(nozzle.processes),
      processes: [...own.processes, ...builtin.processes],
      filaments: [...own.filaments, ...builtin.filaments].filter(isOffered),
    };
  }

  /** What a manager may choose from for a nozzle: everything that fits its printer profile. */
  async fitting(ref: ProfileRef) {
    const cache = await this.cacheOf(ref);
    const [builtin, own] = [await this.builtin(cache), importedProfiles(await this.readImported(true), cache)];
    return {
      diameter: cache.diameter,
      standardProcess: cache.standardProcess,
      usualFilaments: cache.usualFilaments,
      processes: [...own.processes, ...builtin.processes].map(({ key, name, ref: profile, layerHeight }) => ({
        key,
        name,
        ref: profile,
        layerHeight,
      })),
      filaments: [...own.filaments, ...builtin.filaments].map(({ key, name, type }) => ({ key, name, type })),
    };
  }

  /* ----- the settings of a printer ----- */

  private async cacheOf(ref: ProfileRef): Promise<NozzleCache> {
    const values = await this.resolved('machine', ref);
    const volume = volumeOf(values);
    requireOneNozzle(values);
    const row = ref.source === 'imported' ? await this.store.tables.slicerProfiles.get(ref.id) : null;
    const own = ref.source === 'builtin' ? ref.name : (row?.name ?? '');
    // The sidecar names an own printer profile after the built-in one it inherits from.
    const system = ref.source === 'builtin' ? ref.name : (first(values['name']) ?? own);
    const vendor =
      ref.source === 'builtin'
        ? ref.vendor
        : ((await this.client.machines()).find((item) => item.name === system)?.vendor ?? null);
    return {
      name: own,
      diameter: number(values['nozzle_diameter']) ?? 0.4,
      volume,
      limits: limitsOfMachine(values),
      usualFilaments: list(values['default_filament_profile']).map(filamentName),
      standardProcess: first(values['default_print_profile']) ?? null,
      system,
      own,
      vendor,
    };
  }

  /** Reads all profiles of the setup and refuses those that do not go together. */
  private async readSetup(setup: SlicingSetup): Promise<MachineCache> {
    const machine: MachineCache = {};
    const unused = new Set(setup.filaments ?? []);
    for (const { machine: ref } of setup.nozzles) {
      const key = profileKey(ref);
      const cache = (machine[key] = await this.cacheOf(ref));
      if (cache.vendor) await this.read(cache.vendor, cache.system);
      const { processes, filaments, qualities } = await this.offer(setup, machine, key, true);
      for (const quality of QUALITIES)
        if (!processes.some((process) => process.key === qualities[quality]))
          throw new PrinterFailure('profile_incompatible', { name: await this.nameOf(qualities[quality]) });
      if (filaments.length === 0) throw new PrinterFailure('nozzle_no_filament', { name: cache.name });
      for (const filament of filaments) unused.delete(filament.key);
    }
    for (const key of unused) throw new PrinterFailure('profile_incompatible', { name: await this.nameOf(key) });
    return machine;
  }

  private async nameOf(key: string): Promise<string> {
    return (await this.imported()).find((row) => profileKey({ source: 'imported', id: row.id }) === key)?.name ?? key;
  }

  async save(printer: PrinterRow, input: SlicingInput): Promise<PrinterSlicingRow> {
    const current = await this.of(printer.id);
    let setup = (current?.setup ?? null) as SlicingSetup | null;
    let machine = (current?.machine ?? null) as MachineCache | null;
    if (input.setup !== undefined) {
      setup = input.setup === null ? null : checkedSetup(input.setup);
      machine = setup ? await this.readSetup(setup) : null;
    }
    const row = {
      printerId: printer.id,
      membersMaySlice: input.membersMaySlice ?? current?.membersMaySlice ?? true,
      membersAdvanced: input.membersAdvanced ?? current?.membersAdvanced ?? true,
      setup,
      machine,
    };
    await this.store.tables.printerSlicing.upsert(row, { conflictOn: ['printerId'] });
    return row;
  }
}
