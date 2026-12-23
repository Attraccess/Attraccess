import axios from 'axios';
import { pictureName, zigbee2mqttPicture } from './zigbee2mqtt-picture';

describe('zigbee2mqttPicture', () => {
  const get = jest.spyOn(axios, 'get');
  const signal = new AbortController().signal;
  const answer = (status: number) => ({ status, data: new Uint8Array([1, 2, 3]).buffer });
  afterEach(() => get.mockReset());

  it.each([
    ['ZNCZ02LM', 'ZNCZ02LM'],
    ['TS0601: a/b c', 'TS0601--a-b-c'],
    ['../../etc', '..-..-etc'],
    ['a?b#c%', 'a%3Fb%23c%25'],
  ])('asks for %s as one segment of the path', (model, name) => {
    expect(pictureName(model)).toBe(name);
  });

  it.each(['', '.', '..', 'x'.repeat(101), '\ud800'])('asks nothing for %j', async (model) => {
    expect(await zigbee2mqttPicture(model, signal)).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('asks the one host without following redirects, and takes the .jpg when there is no .png', async () => {
    get.mockResolvedValueOnce(answer(404)).mockResolvedValueOnce(answer(200));
    expect(await zigbee2mqttPicture('33951', signal)).toEqual(Buffer.from([1, 2, 3]));
    expect(get.mock.calls.map(([url]) => url)).toEqual([
      'https://www.zigbee2mqtt.io/images/devices/33951.png',
      'https://www.zigbee2mqtt.io/images/devices/33951.jpg',
    ]);
    expect(get.mock.calls[0][1]).toMatchObject({ maxRedirects: 0, timeout: 10_000, maxContentLength: 5 * 1024 * 1024 });
  });

  it('is null when there is neither', async () => {
    get.mockResolvedValue(answer(404));
    expect(await zigbee2mqttPicture('unknown', signal)).toBeNull();
  });

  it.each([302, 403, 500])('takes an answer with %s for no answer, not for "there is none"', async (status) => {
    get.mockResolvedValue(answer(200));
    await zigbee2mqttPicture('ZNCZ02LM', signal);
    expect(get.mock.calls[0][1]?.validateStatus?.(status)).toBe(false);
  });

  it('throws when it cannot be found out', async () => {
    get.mockRejectedValue(new Error('offline'));
    await expect(zigbee2mqttPicture('ZNCZ02LM', signal)).rejects.toThrow('offline');
  });
});
