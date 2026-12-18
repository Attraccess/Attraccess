import { SUPPORTED_CC100_MODELS } from '../../shared/cc100-variants';
import { DIGITAL_TERMINALS, digitalTerminalsFor } from './digital';

describe('digital terminals per CC100 variant', () => {
  // The editor and backend validation use DIGITAL_TERMINALS for every controller. That is only right while every
  // supported variant has exactly this register set; a variant with another digital set must make them variant-aware.
  it.each(SUPPORTED_CC100_MODELS)('%s has exactly the shared DIN/DOUT terminals', (model) => {
    expect(digitalTerminalsFor(model)).toEqual(DIGITAL_TERMINALS);
  });
});
