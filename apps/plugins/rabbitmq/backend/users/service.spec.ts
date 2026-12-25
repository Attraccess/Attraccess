import { Test } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import { RabbitmqUsersService } from './service';
import { RabbitmqManagementClient } from '../management/client';
import { memoryStorage } from '../settings/storage.test-fixture';

describe('RabbitMQ user management', () => {
  const config = { username: 'management' };
  const getMqttServerConfig = jest.fn();
  const request = jest.fn();
  let service: RabbitmqUsersService;
  beforeEach(async () => {
    jest.resetAllMocks();
    getMqttServerConfig.mockResolvedValue(config);
    const module = await Test.createTestingModule({
      providers: [
        RabbitmqUsersService,
        {
          provide: Symbol.for('attraccess.plugin.context'),
          useValue: { getMqttServerConfig, storage: memoryStorage().storage },
        },
        { provide: RabbitmqManagementClient, useValue: { request } },
      ],
    }).compile();
    service = module.get(RabbitmqUsersService);
  });
  it('joins sorted public user metadata with permissions and strips password hashes', async () => {
    request.mockImplementation(
      async (_config, _method, path) =>
        ({
          '/users': [
            { name: 'zeta', tags: ['administrator', ''], password_hash: 'secret' },
            { name: 'alpha', tags: ' management, monitoring ' },
          ],
          '/permissions': [{ user: 'zeta', vhost: '/', configure: '.*', write: '^topic', read: '.*' }],
          '/vhosts': [{ name: 'z' }, { name: '/' }],
        })[path],
    );
    await expect(service.listUsers(2)).resolves.toEqual({
      mqttServerId: 2,
      users: [
        { name: 'alpha', tags: ['management', 'monitoring'], permissions: [] },
        {
          name: 'zeta',
          tags: ['administrator'],
          permissions: [{ vhost: '/', configure: '.*', write: '^topic', read: '.*' }],
        },
      ],
      vhosts: ['/', 'z'],
    });
  });
  it('preserves the stored hash and algorithm when changing tags without a password', async () => {
    request.mockResolvedValueOnce({
      name: 'device/a',
      tags: 'monitoring',
      password_hash: 'stored-hash',
      hashing_algorithm: 'rabbit_password_hashing_sha256',
    });
    await service.upsertUser(2, 'device/a', { tags: ['management'] });
    expect(request).toHaveBeenLastCalledWith({ ...config, managementPort: null }, 'PUT', '/users/device%2Fa', {
      tags: 'management',
      password_hash: 'stored-hash',
      hashing_algorithm: 'rabbit_password_hashing_sha256',
    });
  });
  // RabbitMQ 4 leaves the hash out of GET /users/:name.
  it('keeps the password of a broker that only exports the hash with its definitions', async () => {
    request.mockResolvedValueOnce({ name: 'device', tags: [], has_password: true }).mockResolvedValueOnce({
      users: [
        { name: 'other', password_hash: 'not-this-one' },
        { name: 'device', password_hash: 'stored-hash', hashing_algorithm: 'rabbit_password_hashing_sha256' },
      ],
    });
    await service.upsertUser(2, 'device', { tags: ['management'] });
    expect(request).toHaveBeenNthCalledWith(2, { ...config, managementPort: null }, 'GET', '/definitions');
    expect(request).toHaveBeenLastCalledWith({ ...config, managementPort: null }, 'PUT', '/users/device', {
      tags: 'management',
      password_hash: 'stored-hash',
      hashing_algorithm: 'rabbit_password_hashing_sha256',
    });
  });
  it('keeps a user without a password without one', async () => {
    request.mockResolvedValueOnce({ name: 'device', tags: [], password_hash: '' });
    await service.upsertUser(2, 'device', { tags: [] });
    expect(request).toHaveBeenLastCalledWith(expect.anything(), 'PUT', '/users/device', {
      tags: '',
      password_hash: '',
    });
  });
  it.each<[string, () => Promise<unknown>]>([
    ['without the user', async () => ({ users: [] })],
    ['with a null hash', async () => ({ users: [{ name: 'device', password_hash: null }] })],
    ['without content', async () => undefined],
    ['that does not exist', async () => Promise.reject(new HttpException('missing', 404))],
  ])('writes nothing when the broker answers with an export %s', async (_case, definitions) => {
    request
      .mockResolvedValueOnce({ name: 'device', tags: [], password_hash: null })
      .mockImplementationOnce(definitions);
    await expect(service.upsertUser(2, 'device', { tags: [] })).rejects.toMatchObject({
      message: expect.stringContaining('Enter a new password'),
      status: 502,
    });
    expect(request).not.toHaveBeenCalledWith(expect.anything(), 'PUT', expect.anything(), expect.anything());
  });
  it('requires a password for new users and does not write a partial account', async () => {
    request.mockRejectedValueOnce(new HttpException('missing', 404));
    await expect(service.upsertUser(2, 'device', {})).rejects.toThrow('Password is required');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('creates a user and applies requested permissions with encoded identifiers', async () => {
    request.mockRejectedValueOnce(new HttpException('missing', 404)).mockResolvedValue(undefined);
    await service.upsertUser(2, 'device/a', {
      password: 'local-password',
      permissions: [{ vhost: '/', configure: '', write: '^device', read: '^device' }],
    });
    expect(request).toHaveBeenNthCalledWith(2, { ...config, managementPort: null }, 'PUT', '/users/device%2Fa', {
      tags: '',
      password: 'local-password',
    });
    expect(request).toHaveBeenNthCalledWith(
      3,
      { ...config, managementPort: null },
      'PUT',
      '/permissions/%2F/device%2Fa',
      {
        configure: '',
        write: '^device',
        read: '^device',
      },
    );
  });
  it('does not interpret broker failures as a missing user', async () => {
    const error = new HttpException('unavailable', 503);
    request.mockRejectedValue(error);
    await expect(service.upsertUser(2, 'device', { password: 'p' })).rejects.toBe(error);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('refuses to delete the management account', async () => {
    await expect(service.deleteUser(2, 'management')).rejects.toThrow('Refusing to delete');
    expect(request).not.toHaveBeenCalled();
  });
  it('rejects missing broker configuration before making management requests', async () => {
    getMqttServerConfig.mockResolvedValue(null);
    await expect(service.listUsers(99)).rejects.toThrow('MQTT server not found');
    expect(request).not.toHaveBeenCalled();
  });
});
