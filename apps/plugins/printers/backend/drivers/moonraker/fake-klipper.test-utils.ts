// What Klipper does with a script, for the fake Moonraker: movement, heaters, and the macros of Happy Hare and AFC.
import type { ObjectStatus } from './api-types';

export type FakeChanger = 'happy-hare' | 'afc' | 'macros' | 'none';

const lane = (index: number, material: string, color: string) => ({
  load: material !== '',
  tool_loaded: false,
  material,
  color,
  weight: material ? 750.4 : 0,
  map: `T${index}`,
});

/** The objects a changer adds. Slot 0 PLA white, 1 PLA black, 2 empty, 3 PETG red. */
export function changerObjects(changer: FakeChanger): ObjectStatus {
  if (changer === 'macros') return { 'gcode_macro LOAD_FILAMENT': {}, 'gcode_macro unload_filament': {} };
  if (changer === 'happy-hare')
    return {
      mmu: {
        num_gates: 4,
        gate: -1,
        filament: 'Unloaded',
        action: 'Idle',
        is_paused: false,
        reason_for_pause: '',
        ttg_map: [0, 1, 2, 3],
        gate_status: [1, 2, 0, -1],
        gate_material: ['PLA', 'PLA', '', 'PETG'],
        gate_color: ['ffffff', 'black', '', 'c12e1f'],
        gate_color_rgb: [
          [1, 1, 1],
          [0, 0, 0],
          [0, 0, 0],
          [0.757, 0.18, 0.122],
        ],
      },
    };
  if (changer === 'afc')
    return {
      AFC: {
        lanes: ['lane1', 'lane2', 'lane3', 'lane4'],
        current_load: null,
        current_state: 'Idle',
        error_state: false,
      },
      'AFC_stepper lane1': lane(0, 'PLA', '#FFFFFF'),
      'AFC_stepper lane2': lane(1, 'PLA', '#000000'),
      'AFC_stepper lane3': lane(2, '', ''),
      'AFC_stepper lane4': lane(3, 'PETG', '#C12E1F'),
    };
  return {};
}

/** Answers with the changes a script makes, or null when Klipper refuses it. */
export function runScript(objects: ObjectStatus, script: string): ObjectStatus | null {
  const changes: ObjectStatus = {};
  const now = (name: string) => ({ ...objects[name], ...changes[name] });
  const set = (name: string, fields: Record<string, unknown>) => {
    changes[name] = { ...changes[name], ...fields };
  };
  const setGate = (key: string, gate: number, value: unknown) => {
    const list = [...(now('mmu')[key] as unknown[])];
    list[gate] = value;
    set('mmu', { [key]: list });
  };
  const known = (name: string) => objects[name] !== undefined;

  for (const line of script.split('\n')) {
    const [name, ...rest] = line.split(' ');
    const values = Object.fromEntries(rest.map((part) => part.split('=') as [string, string]));
    const laneName = `AFC_stepper ${values['LANE']}`;
    if (/^(SAVE_GCODE_STATE|RESTORE_GCODE_STATE|G91|M83|LOAD_FILAMENT|UNLOAD_FILAMENT)$/.test(name)) continue;
    else if (name === 'SET_PIN' && values['PIN'] === 'caselight' && known('output_pin caselight'))
      set('output_pin caselight', { value: Number(values['VALUE']) });
    else if (name === 'G28') set('toolhead', { homed_axes: 'xyz' });
    else if (name === 'G1') {
      if (/^[XYZ]/.test(rest[0]) && !now('toolhead')['homed_axes']) return null;
      if (rest[0].startsWith('E') && Number(now('extruder')['temperature']) < 170) return null;
    } else if (name === 'SET_HEATER_TEMPERATURE') set(values['HEATER'], { target: Number(values['TARGET']) });
    else if (name === 'MMU_UNLOAD') set('mmu', { filament: 'Unloaded' });
    else if (name === 'MMU_SELECT') set('mmu', { gate: Number(values['GATE']) });
    else if (name === 'MMU_LOAD') set('mmu', { filament: 'Loaded' });
    else if (name === 'MMU_GATE_MAP') {
      setGate('gate_material', Number(values['GATE']), values['MATERIAL']);
      setGate('gate_color', Number(values['GATE']), values['COLOR']);
      setGate('gate_status', Number(values['GATE']), 1);
    } else if (name === 'MMU_TTG_MAP') setGate('ttg_map', Number(values['TOOL']), Number(values['GATE']));
    else if (name === 'CHANGE_TOOL' || name === 'TOOL_UNLOAD') {
      for (const other of Object.keys(objects).filter((item) => item.startsWith('AFC_stepper ')))
        set(other, { tool_loaded: other === laneName });
      set('AFC', { current_load: values['LANE'] ?? null });
    } else if (name === 'SET_MATERIAL' && known(laneName)) set(laneName, { material: values['MATERIAL'] });
    else if (name === 'SET_COLOR' && known(laneName)) set(laneName, { color: `#${values['COLOR']}` });
    else if (name === 'SET_MAP' && known(laneName)) {
      const before = now(laneName)['map'];
      const holder = Object.keys(objects).find(
        (item) => item.startsWith('AFC_stepper ') && now(item)['map'] === values['MAP'],
      );
      // AFC swaps the two; a tool nobody has is only logged.
      if (!holder) continue;
      set(holder, { map: before });
      set(laneName, { map: values['MAP'] });
    } else return null;
  }
  return changes;
}
