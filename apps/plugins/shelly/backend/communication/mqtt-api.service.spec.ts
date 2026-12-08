import { formatMqttServer, parseMqttServer, ShellyMqttApiService } from './mqtt-api.service';
import { ShellyHttpClient, ShellyNetworkError, ShellyUnauthorizedError } from './http-client';

describe('ShellyMqttApiService', () => {
  const fetchMock = jest.fn();
  let service: ShellyMqttApiService;

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as typeof fetch;
    service = new ShellyMqttApiService(new ShellyHttpClient());
  });

  const calledUrls = () => fetchMock.mock.calls.map(([url]) => url as string);
  const postedBody = (index: number) => JSON.parse(fetchMock.mock.calls[index][1].body as string);

  describe('Gen1', () => {
    const gen1 = { ipAddress: '192.168.1.30', generation: 1 };

    it('reads the mqtt block of /settings and the connection from /status, without the password', async () => {
      fetchMock.mockImplementation(async (url: string) =>
        jsonResponse(
          url.endsWith('/settings')
            ? {
                device: { hostname: 'shelly1-B929CC' },
                mqtt: { enable: true, server: '192.168.1.5:1884', user: 'relay', pass: 'leaked', id: 'shelly1-B929CC' },
              }
            : { mqtt: { connected: true } },
        ),
      );

      const state = await service.getMqttState(gen1);

      expect(calledUrls()).toEqual(['http://192.168.1.30/settings', 'http://192.168.1.30/status']);
      expect(state).toEqual({
        enabled: true,
        host: '192.168.1.5',
        port: 1884,
        tls: 'off',
        username: 'relay',
        clientId: 'shelly1-B929CC',
        topicPrefix: null,
        connected: true,
        deviceId: 'shelly1-B929CC',
      });
      expect(JSON.stringify(state)).not.toContain('leaked');
    });

    it('sets the broker through /settings/mqtt and then reboots', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}));

      await expect(
        service.setMqttConfig(gen1, {
          enabled: true,
          host: 'broker.lan',
          port: 1883,
          tls: 'off',
          username: 'relay',
          password: 'p@ss word',
          clientId: 'workshop-relay',
        }),
      ).resolves.toEqual({ rebooted: true, restartUnconfirmed: false });

      const settings = new URL(calledUrls()[0]);
      expect(settings.pathname).toBe('/settings/mqtt');
      expect(Object.fromEntries(settings.searchParams)).toEqual({
        mqtt_enable: 'true',
        mqtt_server: 'broker.lan:1883',
        mqtt_user: 'relay',
        mqtt_pass: 'p@ss word',
        mqtt_id: 'workshop-relay',
      });
      expect(calledUrls()[1]).toBe('http://192.168.1.30/reboot');
    });

    it('leaves mqtt_pass (and an unchanged id) out to keep the device values', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}));

      await service.setMqttConfig(gen1, { enabled: true, host: 'broker.lan', port: 1883, tls: 'off', username: 'u' });

      const params = new URL(calledUrls()[0]).searchParams;
      expect(params.has('mqtt_pass')).toBe(false);
      expect(params.has('mqtt_id')).toBe(false);
    });

    it('only switches MQTT off when disabling', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}));

      await service.setMqttConfig(gen1, { enabled: false, host: '', port: 1883, tls: 'off', username: null });

      expect(calledUrls()).toEqual([
        'http://192.168.1.30/settings/mqtt?mqtt_enable=false',
        'http://192.168.1.30/reboot',
      ]);
    });

    it('is never in Zigbee mode and asks nothing', async () => {
      await expect(service.getZigbeeMode(gen1)).resolves.toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('Gen2+', () => {
    const gen2 = { ipAddress: '192.168.1.31', generation: 2 };

    it('reads MQTT.GetConfig, MQTT.GetStatus and the device id', async () => {
      fetchMock.mockImplementation(async (url: string) => {
        if (url.endsWith('MQTT.GetConfig')) {
          return jsonResponse({
            enable: true,
            server: 'broker.lan:8883',
            client_id: null,
            user: 'pro1',
            ssl_ca: 'ca.pem',
            topic_prefix: 'workshop/pro1',
          });
        }
        if (url.endsWith('MQTT.GetStatus')) return jsonResponse({ connected: false });
        return jsonResponse({ id: 'shellypro1-aabbcc' });
      });

      await expect(service.getMqttState(gen2)).resolves.toEqual({
        enabled: true,
        host: 'broker.lan',
        port: 8883,
        tls: 'verify',
        username: 'pro1',
        clientId: 'shellypro1-aabbcc',
        topicPrefix: 'workshop/pro1',
        connected: false,
        deviceId: 'shellypro1-aabbcc',
      });
      expect(calledUrls()).toEqual([
        'http://192.168.1.31/rpc/MQTT.GetConfig',
        'http://192.168.1.31/rpc/MQTT.GetStatus',
        'http://192.168.1.31/shelly',
      ]);
    });

    it.each([
      [null, 'off'],
      ['*', 'insecure'],
      ['ca.pem', 'verify'],
    ])('reads ssl_ca %s as tls %s', async (sslCa, tls) => {
      fetchMock.mockImplementation(async (url: string) =>
        jsonResponse(url.endsWith('MQTT.GetConfig') ? { enable: false, server: null, ssl_ca: sslCa } : {}),
      );
      await expect(service.getMqttState(gen2)).resolves.toMatchObject({ tls, host: '', port: 1883 });
    });

    it('sends MQTT.SetConfig and reboots when the device asks for a restart', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ restart_required: true }))
        .mockResolvedValueOnce(jsonResponse(null));

      await expect(
        service.setMqttConfig(gen2, {
          enabled: true,
          host: 'broker.lan',
          port: 8883,
          tls: 'insecure',
          username: 'pro1',
          password: 'secret',
          clientId: 'pro1',
          topicPrefix: 'workshop/pro1',
        }),
      ).resolves.toEqual({ rebooted: true, restartUnconfirmed: false });

      expect(calledUrls()).toEqual(['http://192.168.1.31/rpc/MQTT.SetConfig', 'http://192.168.1.31/rpc/Shelly.Reboot']);
      expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' });
      expect(postedBody(0)).toEqual({
        config: {
          enable: true,
          server: 'broker.lan:8883',
          client_id: 'pro1',
          user: 'pro1',
          pass: 'secret',
          ssl_ca: '*',
          topic_prefix: 'workshop/pro1',
        },
      });
    });

    it('leaves pass out to keep the device password and does not reboot without restart_required', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({ restart_required: false }));

      await expect(
        service.setMqttConfig(gen2, { enabled: true, host: 'fd00::5', port: 1883, tls: 'verify', username: 'pro1' }),
      ).resolves.toEqual({ rebooted: false, restartUnconfirmed: false });

      expect(postedBody(0)).toEqual({
        config: { enable: true, server: '[fd00::5]:1883', user: 'pro1', ssl_ca: 'ca.pem' },
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('reports a restart call that fails after the settings were written as unconfirmed, not as a failed push', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ restart_required: true }))
        .mockRejectedValueOnce(new Error('socket hang up'));

      await expect(
        service.setMqttConfig(gen2, { enabled: true, host: 'broker.lan', port: 1883, tls: 'off', username: 'pro1' }),
      ).resolves.toEqual({ rebooted: true, restartUnconfirmed: true });
    });

    it('sends only the switch when turning MQTT off', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({ restart_required: false }));

      await service.setMqttConfig(gen2, { enabled: false, host: 'broker.lan', port: 1883, tls: 'off', username: null });

      expect(postedBody(0)).toEqual({ config: { enable: false } });
    });

    it('detects Zigbee mode from Zigbee.GetConfig', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({ enable: true }));
      await expect(service.getZigbeeMode(gen2)).resolves.toBe(true);
      expect(calledUrls()).toEqual(['http://192.168.1.31/rpc/Zigbee.GetConfig']);

      fetchMock.mockResolvedValueOnce(jsonResponse({ enable: false }));
      await expect(service.getZigbeeMode(gen2)).resolves.toBe(false);
    });

    it('treats a missing Zigbee handler (404) and other device answers as not Zigbee', async () => {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 404, message: 'No handler for Zigbee.GetConfig' }), { status: 404 }),
      );
      await expect(service.getZigbeeMode(gen2)).resolves.toBe(false);

      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
      await expect(service.getZigbeeMode(gen2)).resolves.toBe(false);
    });

    it('passes on an unreachable device, so the caller does not wait for it a second time', async () => {
      fetchMock.mockRejectedValueOnce(new Error('socket hang up'));
      await expect(service.getZigbeeMode(gen2)).rejects.toBeInstanceOf(ShellyNetworkError);
    });

    it('passes a refused admin password on', async () => {
      fetchMock.mockResolvedValueOnce(new Response('', { status: 401 }));
      await expect(service.getZigbeeMode(gen2)).rejects.toBeInstanceOf(ShellyUnauthorizedError);
    });
  });

  it.each([
    ['broker.lan:1884', { host: 'broker.lan', port: 1884 }],
    ['broker.lan', { host: 'broker.lan', port: 1883 }],
    ['[fd00::1]:8883', { host: 'fd00::1', port: 8883 }],
    ['fd00::1', { host: 'fd00::1', port: 1883 }],
    ['', { host: '', port: 1883 }],
  ])('parses server %s', (server, expected) => {
    expect(parseMqttServer(server)).toEqual(expected);
  });

  it('formats IPv6 hosts with brackets', () => {
    expect(formatMqttServer('fd00::1', 1883)).toBe('[fd00::1]:1883');
    expect(formatMqttServer('10.0.0.2', 1883)).toBe('10.0.0.2:1883');
  });
});

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as Response;
}
