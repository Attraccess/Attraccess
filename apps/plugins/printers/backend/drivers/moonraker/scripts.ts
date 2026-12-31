// The G-code and macros for filament, movement and temperatures. Everything in them was checked: numbers, names from a
// list, colours and lane names that match a pattern.
import { COLOR_PATTERN, filamentOf } from '../../../shared/filament/filaments';
import type { HandlingCommand } from '../contract';
import type { ChangerKind } from './changer';

const lines = (...parts: string[]): string => parts.join('\n');

const STATE = 'attraccess';
/** After a script that broke off: Klipper keeps what it changed. */
export const RESTORE = `RESTORE_GCODE_STATE NAME=${STATE}`;
const kept = (...parts: string[]): string => lines(`SAVE_GCODE_STATE NAME=${STATE}`, ...parts, RESTORE);

export const LOAD_MACRO = 'LOAD_FILAMENT';
export const UNLOAD_MACRO = 'UNLOAD_FILAMENT';

export function loadScript(kind: ChangerKind, address: string): string {
  if (kind === 'afc') return `CHANGE_TOOL LANE=${address}`;
  return lines('MMU_UNLOAD', `MMU_SELECT GATE=${address}`, 'MMU_LOAD');
}

export const unloadScript = (kind: ChangerKind | null): string =>
  kind === null ? UNLOAD_MACRO : kind === 'afc' ? 'TOOL_UNLOAD' : 'MMU_UNLOAD';

/** Null: the material or colour is none that may be sent. */
export function slotScript(kind: ChangerKind, address: string, material: string, color: string): string | null {
  if (!filamentOf(material) || !COLOR_PATTERN.test(color)) return null;
  const hex = color.slice(1).toUpperCase();
  if (kind === 'happy-hare') return `MMU_GATE_MAP GATE=${address} MATERIAL=${material} COLOR=${hex.toLowerCase()}`;
  return lines(`SET_MATERIAL LANE=${address} MATERIAL=${material}`, `SET_COLOR LANE=${address} COLOR=${hex}`);
}

export const mapScript = (kind: ChangerKind, tool: number, address: string): string =>
  kind === 'afc' ? `SET_MAP LANE=${address} MAP=T${tool}` : `MMU_TTG_MAP TOOL=${tool} GATE=${address}`;

type SimpleCommand = Extract<HandlingCommand, { type: 'extrude' | 'move' | 'temperature' }>;

/** Movements keep Klipper's limits: it refuses what leaves the axis or is not homed. */
export function simpleScript(command: SimpleCommand, extruder: string): string {
  switch (command.type) {
    case 'extrude':
      return kept('M83', `G1 E${command.millimetres} F300`);
    case 'move':
      return kept(
        'G91',
        `G1 ${command.axis.toUpperCase()}${command.millimetres} F${command.axis === 'z' ? 600 : 3000}`,
      );
    case 'temperature':
      return `SET_HEATER_TEMPERATURE HEATER=${command.heater === 'bed' ? 'heater_bed' : extruder} TARGET=${command.celsius}`;
  }
}
