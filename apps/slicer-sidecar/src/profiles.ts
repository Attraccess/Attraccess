// OrcaSlicer's profiles as JSON: `inherits` and `include` are resolved here, so the slicer gets complete settings.
import type {
  MachineOptions,
  MachineProfileInfo,
  ProfileKind,
  ProfileSelection,
  ProfileValues,
} from '@attraccess/slicer-contract';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { ApiError } from './api-error';
import { matchesCondition } from './condition';
import { baseName, filamentIdOf, readFilamentIds, type FilamentIds } from './filament-ids';

type Raw = Record<string, unknown>;

/** Filaments every vendor can use. */
const LIBRARY = 'OrcaFilamentLibrary';
const MAX_DEPTH = 20;
/** Keys that describe the file, not the settings. */
const META = new Set(['type', 'name', 'inherits', 'include', 'instantiation', 'from', 'setting_id']);

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : typeof value === 'string' && value ? [value] : [];

const text = (value: unknown): string | null => strings(value)[0] ?? null;

export class Profiles {
  private readonly cache = new Map<string, Promise<Map<string, Raw>>>();
  private vendorList: Promise<string[]> | null = null;
  private machineList: Promise<MachineProfileInfo[]> | null = null;
  private filamentIds: Promise<FilamentIds> | null = null;

  constructor(private readonly dir: string) {}

  vendors(): Promise<string[]> {
    return (this.vendorList ??= readdir(this.dir, { withFileTypes: true }).then((entries) =>
      entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort(),
    ));
  }

  /** The profiles of one kind of one vendor by name. */
  private files(vendor: string, kind: ProfileKind): Promise<Map<string, Raw>> {
    const key = `${vendor}/${kind}`;
    let loaded = this.cache.get(key);
    if (!loaded) {
      loaded = this.load(join(this.dir, vendor, kind));
      this.cache.set(key, loaded);
    }
    return loaded;
  }

  private async load(dir: string): Promise<Map<string, Raw>> {
    const found = new Map<string, Raw>();
    const entries = await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      try {
        const profile = JSON.parse(await readFile(join(entry.parentPath, entry.name), 'utf8')) as Raw;
        // Some profiles have no `name`; OrcaSlicer then knows them by their file name.
        const name = typeof profile['name'] === 'string' ? profile['name'] : basename(entry.name, '.json');
        found.set(name, { ...profile, name });
      } catch {
        // A file that is not JSON is not a profile.
      }
    }
    return found;
  }

  private async lookup(kind: ProfileKind, name: string, vendor: string | undefined): Promise<[Raw, string] | null> {
    const known = await this.vendors();
    // Vendor names come from requests: only folders that exist are read.
    const preferred = [vendor, LIBRARY].filter((item): item is string => !!item && known.includes(item));
    const candidates = vendor ? preferred : [...preferred, ...known.filter((item) => item !== LIBRARY)];
    for (const candidate of candidates) {
      const profile = (await this.files(candidate, kind)).get(name);
      if (profile) return [profile, candidate];
    }
    return null;
  }

  private async flatten(kind: ProfileKind, profile: Raw, vendor: string | undefined, depth = 0): Promise<Raw> {
    if (depth > MAX_DEPTH) throw new ApiError('unknown_profile', 'The profile inherits too deeply.');
    const parent = async (name: string, what: string) => {
      const found = await this.lookup(kind, name, vendor);
      if (!found) throw new ApiError('unknown_profile', `The profile "${name}" (${what}) is not available.`);
      return this.flatten(kind, found[0], found[1], depth + 1);
    };
    let merged: Raw = {};
    if (typeof profile['inherits'] === 'string' && profile['inherits'])
      merged = await parent(profile['inherits'], 'inherits');
    for (const name of strings(profile['include'])) {
      const included = await parent(name, 'include');
      for (const [key, value] of Object.entries(included)) if (!META.has(key)) merged[key] = value;
    }
    const result = { ...merged, ...profile };
    delete result['inherits'];
    delete result['include'];
    return result;
  }

  /** The nearest profile up the `inherits` chain that stands for a printer people can choose. */
  private async builtinParent(content: Raw): Promise<string | null> {
    let name = content['inherits'];
    let vendor: string | undefined;
    for (let depth = 0; depth < MAX_DEPTH && typeof name === 'string' && name; depth++) {
      const found = await this.lookup('machine', name, vendor);
      if (!found) return null;
      if (found[0]['instantiation'] !== 'false') return name;
      [name, vendor] = [found[0]['inherits'], found[1]];
    }
    return null;
  }

  /** The complete settings of a selection, with its overrides applied. */
  async resolve(kind: ProfileKind, selection: ProfileSelection): Promise<ProfileValues> {
    let vendor = selection.vendor;
    let source: Raw;
    if (selection.content) {
      source = selection.content;
    } else {
      const found = selection.name ? await this.lookup(kind, selection.name, vendor) : null;
      if (!found) throw new ApiError('unknown_profile', `The profile "${selection.name}" is not available.`);
      [source, vendor] = found;
    }
    const flat = await this.flatten(kind, source, vendor);
    const values: Raw = { ...flat, ...selection.overrides };
    // Post-processing scripts would run programs inside the sidecar.
    delete values['post_process'];
    values['type'] = kind;
    values['from'] = 'system';
    values['name'] = typeof values['name'] === 'string' ? values['name'] : (selection.name ?? 'profile');
    if (kind === 'machine' && selection.content) {
      // Process profiles list the printers they are for by name: an own printer profile is for those of the built-in
      // one it inherits from, so it goes by that name.
      values['name'] = (await this.builtinParent(selection.content)) ?? values['name'];
    }
    return values as ProfileValues;
  }

  /** Printers of every vendor with one nozzle; multi-nozzle machines cannot be assigned safely. */
  machines(): Promise<MachineProfileInfo[]> {
    return (this.machineList ??= this.readMachines());
  }

  private async readMachines(): Promise<MachineProfileInfo[]> {
    const list: MachineProfileInfo[] = [];
    for (const vendor of await this.vendors()) {
      for (const [name, profile] of await this.files(vendor, 'machine')) {
        if (profile['instantiation'] === 'false') continue;
        const flat = await this.flatten('machine', profile, vendor).catch(() => null);
        if (!flat || !text(flat['printer_model']) || !isSingleNozzle(flat)) continue;
        list.push({
          vendor,
          name,
          model: text(flat['printer_model']) as string,
          nozzle: Number(text(flat['nozzle_diameter'])),
          defaultProcess: text(flat['default_print_profile']),
          defaultFilaments: strings(flat['default_filament_profile']),
        });
      }
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The process and filament profiles made for a printer profile, each with its values of `keys`. */
  async options(vendor: string, machine: string, keys: readonly string[] = []): Promise<MachineOptions> {
    const known = await this.vendors();
    if (!known.includes(vendor)) throw new ApiError('unknown_profile', 'Unknown vendor.');
    const source = (await this.files(vendor, 'machine')).get(machine);
    const settings = source ? await this.flatten('machine', source, vendor).catch(() => null) : null;
    const matching = async (kind: ProfileKind, folder: string, withUnrestricted: boolean) => {
      const found: [string, Raw][] = [];
      for (const [name, profile] of await this.files(folder, kind)) {
        if (profile['instantiation'] === 'false') continue;
        const flat = await this.flatten(kind, profile, folder).catch(() => null);
        if (!flat) continue;
        if (isFor(flat, machine, settings, withUnrestricted)) found.push([name, flat]);
      }
      return found;
    };
    const processes = await matching('process', vendor, false);
    const own = await matching('filament', vendor, false);
    const library = known.includes(LIBRARY) && vendor !== LIBRARY ? await matching('filament', LIBRARY, true) : [];
    // The library's generic filaments carry no printer list; one of the same name made for this printer wins.
    const taken = new Set(own.map(([name]) => baseName(name)));
    const made = library.filter(([name, flat]) => names(flat, machine) && !taken.has(baseName(name)));
    for (const [name] of made) taken.add(baseName(name));
    const generic = library.filter(([name]) => !taken.has(baseName(name)));
    const ids = await (this.filamentIds ??= readFilamentIds(this.dir));
    const values = (flat: Raw) =>
      keys.length ? { values: Object.fromEntries(keys.flatMap((key) => (key in flat ? [[key, flat[key]]] : []))) } : {};
    return {
      processes: processes
        .map(([name, flat]) => ({
          name,
          layerHeight: Number(text(flat['layer_height'])) || null,
          ...(values(flat) as { values?: ProfileValues }),
        }))
        .sort((a, b) => (a.layerHeight ?? 0) - (b.layerHeight ?? 0) || a.name.localeCompare(b.name)),
      filaments: [...own, ...made, ...generic]
        .map(([name, flat]) => ({
          name,
          type: text(flat['filament_type']),
          filamentId: filamentIdOf({ ...flat, name }, ids),
          ...(values(flat) as { values?: ProfileValues }),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }
}

const names = (profile: Raw, printer: string): boolean => strings(profile['compatible_printers']).includes(printer);

/** By its printer list, or by its condition on the printer's settings; the library's profiles may name neither. */
function isFor(profile: Raw, name: string, machine: Raw | null, withUnrestricted: boolean): boolean {
  const printers = strings(profile['compatible_printers']);
  if (printers.length > 0) return printers.includes(name);
  const condition = text(profile['compatible_printers_condition']);
  if (condition) return !!machine && matchesCondition(condition, machine);
  return withUnrestricted;
}

export const isSingleNozzle = (machine: Raw): boolean =>
  strings(machine['nozzle_diameter']).length === 1 &&
  strings(machine['extruder_max_nozzle_count']).every((count) => Number(count) <= 1);
