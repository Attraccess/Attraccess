import { matchesCondition } from './condition';

const machine = {
  printer_notes: 'PRINTER_VENDOR_PRUSA3D\nPRINTER_MODEL_MK4S\n',
  nozzle_diameter: ['0.4'],
  single_extruder_multi_material: '0',
};

describe('matchesCondition', () => {
  it.each([
    'printer_notes=~/.*MK4S.*/ and nozzle_diameter[0]==0.4',
    'printer_notes=~/.*MK4S.*/ and nozzle_diameter[0]==0.4 and printer_notes!~/.*HF_NOZZLE.*/',
    'printer_notes=~/.*PRINTER_MODEL_MK4S[^_a-zA-Z0-9].*/',
  ])('accepts %s', (condition) => expect(matchesCondition(condition, machine)).toBe(true));

  it.each([
    'printer_notes=~/.*MK4S.*/ and nozzle_diameter[0]==0.6',
    'printer_notes=~/.*COREONE.*/',
    'single_extruder_multi_material',
    'printer_notes=~/.*MK4S.*/ or nozzle_diameter[0]==0.4',
    'printer_notes=~/(/',
  ])('refuses %s', (condition) => expect(matchesCondition(condition, machine)).toBe(false));
});
