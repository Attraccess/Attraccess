import { pluginDeviceId } from './device-ids';

describe('pluginDeviceId', () => {
  it('keeps the id a valid, readable MQTT topic level', () => {
    expect(pluginDeviceId('@acme/press', 'p1')).toBe('plugin-@acme_press-p1');
    expect(pluginDeviceId('a+b#c', 'p1')).toBe('plugin-a_b_c-p1');
    expect(pluginDeviceId('a b\tc\nd\u0000e​f g\ud800', 'p1')).toBe('plugin-a_b_c_d_e_f_g_-p1');
  });
});
