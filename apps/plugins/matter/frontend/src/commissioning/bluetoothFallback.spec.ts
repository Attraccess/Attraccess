import { describe, expect, it } from 'vitest';
import { continuesOverBluetooth } from './bluetoothFallback';

const ended = (code: string, bluetooth?: { carrier: 'browser'; relayId: null }) => ({
  state: 'failed' as const,
  failure: { code },
  bluetooth,
});
const kept = { code: '34970112332', chosen: false };
const chosen = { ...kept, chosen: true };

describe('continuesOverBluetooth', () => {
  it('continues a network attempt that did not find the device', () => {
    expect(continuesOverBluetooth(ended('device_not_found'), kept)).toBe(true);
  });

  it('continues a cancelled network attempt only when the person chose Bluetooth', () => {
    expect(continuesOverBluetooth(ended('cancelled'), chosen)).toBe(true);
    expect(continuesOverBluetooth(ended('cancelled'), kept)).toBe(false);
  });

  it('never continues without a kept code, a Bluetooth session, or another outcome', () => {
    expect(continuesOverBluetooth(ended('device_not_found'), null)).toBe(false);
    expect(continuesOverBluetooth(null, kept)).toBe(false);
    expect(continuesOverBluetooth(ended('device_not_found', { carrier: 'browser', relayId: null }), kept)).toBe(false);
    expect(continuesOverBluetooth(ended('pase_failed'), chosen)).toBe(false);
    expect(continuesOverBluetooth({ state: 'running', failure: null, bluetooth: undefined }, kept)).toBe(false);
  });
});
