import { SUPPORTED_CC100_MODELS } from '../../shared/cc100-variants';
import { DIGITAL_TERMINALS, digitalTerminalsFor } from './digital';

describe('digital terminals per CC100 variant', () => {
  // The editor and backend validation use DIGITAL_TERMINALS for every controller. That is only right while every
  // supported variant has exactly these channels; a variant with another digital set must make them variant-aware.
  it.each(SUPPORTED_CC100_MODELS)('%s has exactly the shared DO1..DO4 and DI1..DI8 channels', (model) => {
    expect(digitalTerminalsFor(model).map(({ channel, direction }) => ({ channel, direction }))).toEqual(
      DIGITAL_TERMINALS.map(({ channel, direction }) => ({ channel, direction })),
    );
  });

  it('labels the 751-9402 outputs as its X5 DIO1..DIO4 and keeps the register names elsewhere', () => {
    expect(digitalTerminalsFor('751-9402').map((terminal) => terminal.label)).toEqual([
      'DIO1',
      'DIO2',
      'DIO3',
      'DIO4',
      ...DIGITAL_TERMINALS.slice(4).map((terminal) => terminal.label),
    ]);
    expect(digitalTerminalsFor('751-9301')).toEqual(DIGITAL_TERMINALS);
  });
});
