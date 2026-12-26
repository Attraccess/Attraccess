import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Auth, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Param,
  Put,
  Query,
} from '@nestjs/common';
import { RabbitmqPermissionDto, UpsertRabbitmqUserDto } from './dto';
import { ParseMqttServerIdPipe } from '../management/mqtt-server-id.pipe';
import { RabbitmqManagementClient } from '../management/client';
import { requireMqttServerConfig, type RabbitmqServerConfig } from '../management/config';
import { RABBITMQ_MANAGE_PERMISSION, RABBITMQ_VIEW_PERMISSION } from '../permissions';

export const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

// Shared types for RabbitMQ user management (ATT-522).
//
// Mirrored on the frontend in frontend/src/users-api.ts — the backend and
// frontend are separate bundles with no shared module (same approach as
// rabbitmq-detection.types.ts).

// Permissions one user holds on one vhost. The three fields are RabbitMQ
// permission regexes (configure / write / read).
export interface RabbitmqPermission {
  readonly vhost: string;
  readonly configure: string;
  readonly write: string;
  readonly read: string;
}

// One RabbitMQ user as the plugin presents it: name, tags and the permissions
// across all vhosts, joined from GET /api/users + GET /api/permissions.
export interface RabbitmqUser {
  readonly name: string;
  readonly tags: string[];
  readonly permissions: RabbitmqPermission[];
}

// Response of GET /rabbitmq/users/:mqttServerId. Includes the vhost list so the
// UI can offer vhost choices without an extra round trip.
export interface RabbitmqUserList {
  readonly mqttServerId: number;
  readonly users: RabbitmqUser[];
  readonly vhosts: string[];
}

// The permissions an MQTT client needs on a RabbitMQ broker: it may only
// (re)declare its own subscription queues, and publish/consume via the topic
// exchange. Documented in .env.docker-compose at the repo root.
export const DEFAULT_MQTT_PERMISSIONS = {
  configure: '^mqtt-subscription-.*$',
  write: '^(amq\\.topic|mqtt-subscription-.*)$',
  read: '^(amq\\.topic|mqtt-subscription-.*)$',
} as const;

// Body of PUT /api/users/:name. RabbitMQ replaces the whole user record, so an
// update that should keep the password re-sends the stored hash.
export interface PutUserBody {
  tags: string;
  password?: string;
  password_hash?: string;
  hashing_algorithm?: string;
}

export interface RawPermission {
  user: string;
  vhost: string;
  configure: string;
  write: string;
  read: string;
}

// Raw shapes returned by the RabbitMQ management API. Only the fields we read.
export interface RawUser {
  name: string;
  // Array on RabbitMQ >= 3.9, comma-separated string on older brokers.
  tags?: string[] | string;
  password_hash?: string;
  hashing_algorithm?: string;
}

export interface RawVhost {
  name: string;
}

// Raw shapes returned by the RabbitMQ management API. Only the fields we read.
// Body of PUT /api/users/:name. RabbitMQ replaces the whole user record, so an
// update that should keep the password re-sends the stored hash.

@Injectable()
export class RabbitmqUsersService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(RabbitmqManagementClient) private readonly client: RabbitmqManagementClient,
  ) {}

  // Lists all users with their per-vhost permissions, plus the vhost list for
  // the UI's vhost choices. Three management calls, joined here.
  async listUsers(mqttServerId: number): Promise<RabbitmqUserList> {
    const config = await requireMqttServerConfig(this.context, mqttServerId);

    const [rawUsers, rawPermissions, rawVhosts] = await Promise.all([
      this.client.request<RawUser[]>(config, 'GET', '/users'),
      this.client.request<RawPermission[]>(config, 'GET', '/permissions'),
      this.client.request<RawVhost[]>(config, 'GET', '/vhosts'),
    ]);

    const permissionsByUser = new Map<string, RabbitmqPermission[]>();
    for (const permission of rawPermissions ?? []) {
      const list = permissionsByUser.get(permission.user) ?? [];
      list.push({
        vhost: permission.vhost,
        configure: permission.configure,
        write: permission.write,
        read: permission.read,
      });
      permissionsByUser.set(permission.user, list);
    }

    const users: RabbitmqUser[] = (rawUsers ?? []).map((user) => ({
      name: user.name,
      tags: this.normalizeTags(user.tags),
      permissions: permissionsByUser.get(user.name) ?? [],
    }));
    users.sort((a, b) => a.name.localeCompare(b.name));

    return {
      mqttServerId,
      users,
      vhosts: (rawVhosts ?? []).map((vhost) => vhost.name).sort((a, b) => a.localeCompare(b)),
    };
  }

  // Creates or updates one user, optionally applying per-vhost permissions in
  // the same operation (used by the create form's "default MQTT permissions").
  async upsertUser(mqttServerId: number, username: string, dto: UpsertRabbitmqUserDto): Promise<void> {
    this.assertValidName(username, 'Username');
    const config = await requireMqttServerConfig(this.context, mqttServerId);

    const existing = await this.findUser(config, username);
    const password = dto.password?.length ? dto.password : undefined;

    if (!existing && !password) {
      throw new HttpException('Password is required when creating a new user.', HttpStatus.BAD_REQUEST);
    }

    const body: PutUserBody = { tags: (dto.tags ?? this.normalizeTags(existing?.tags)).join(',') };
    if (password) {
      body.password = password;
    } else if (existing) {
      Object.assign(body, await this.storedPassword(config, username, existing));
    }

    await this.client.request(config, 'PUT', `/users/${encodeURIComponent(username)}`, body);

    for (const permission of dto.permissions ?? []) {
      await this.putPermission(config, username, permission);
    }
  }

  async deleteUser(mqttServerId: number, username: string): Promise<void> {
    this.assertValidName(username, 'Username');
    const config = await requireMqttServerConfig(this.context, mqttServerId);

    if (config.username !== null && config.username === username) {
      // Deleting the account the management calls run as would lock the plugin
      // (and the broker connection) out.
      throw new HttpException(
        'Refusing to delete the user the MQTT server connection is configured with.',
        HttpStatus.BAD_REQUEST,
      );
    }

    // RabbitMQ drops the user's permissions together with the user.
    await this.client.request(config, 'DELETE', `/users/${encodeURIComponent(username)}`);
  }

  async setPermissions(mqttServerId: number, username: string, dto: RabbitmqPermissionDto): Promise<void> {
    this.assertValidName(username, 'Username');
    const config = await requireMqttServerConfig(this.context, mqttServerId);
    await this.putPermission(config, username, dto);
  }

  async clearPermissions(mqttServerId: number, username: string, vhost: string): Promise<void> {
    this.assertValidName(username, 'Username');
    this.assertValidName(vhost, 'Vhost');
    const config = await requireMqttServerConfig(this.context, mqttServerId);
    await this.client.request(
      config,
      'DELETE',
      `/permissions/${encodeURIComponent(vhost)}/${encodeURIComponent(username)}`,
    );
  }

  private async putPermission(
    config: RabbitmqServerConfig,
    username: string,
    permission: RabbitmqPermissionDto,
  ): Promise<void> {
    await this.client.request(
      config,
      'PUT',
      `/permissions/${encodeURIComponent(permission.vhost)}/${encodeURIComponent(username)}`,
      {
        configure: permission.configure ?? '',
        write: permission.write ?? '',
        read: permission.read ?? '',
      },
    );
  }

  // PUT replaces the whole user record, so keeping a password means re-sending the stored hash. RabbitMQ 4 no longer
  // returns it with the user; the definitions export (administrators only, like the PUT) still does. An empty hash is
  // a user without a password and stays one.
  private async storedPassword(
    config: RabbitmqServerConfig,
    username: string,
    existing: RawUser,
  ): Promise<Pick<PutUserBody, 'password_hash' | 'hashing_algorithm'>> {
    const stored = typeof existing.password_hash === 'string' ? existing : await this.exportedUser(config, username);

    if (typeof stored?.password_hash !== 'string') {
      // Writing the user without a hash would remove its password.
      throw new HttpException(
        'The broker does not reveal the stored password. Enter a new password to change this user.',
        HttpStatus.BAD_GATEWAY,
      );
    }
    return { password_hash: stored.password_hash, hashing_algorithm: stored.hashing_algorithm };
  }

  private async exportedUser(config: RabbitmqServerConfig, username: string): Promise<RawUser | undefined> {
    const definitions = await this.read<{ users?: RawUser[] }>(config, '/definitions');
    return definitions?.users?.find((user) => user.name === username);
  }

  // Reads one user; null when the broker doesn't know the name.
  private findUser(config: RabbitmqServerConfig, username: string): Promise<RawUser | null> {
    return this.read<RawUser>(config, `/users/${encodeURIComponent(username)}`);
  }

  // Null when the broker answers 404.
  private async read<T>(config: RabbitmqServerConfig, path: string): Promise<T | null> {
    try {
      return await this.client.request<T>(config, 'GET', path);
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === HttpStatus.NOT_FOUND) {
        return null;
      }
      throw error;
    }
  }

  private normalizeTags(tags: RawUser['tags']): string[] {
    if (Array.isArray(tags)) {
      return tags.filter((tag) => tag.length > 0);
    }
    if (typeof tags === 'string' && tags.length > 0) {
      return tags
        .split(',')
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0);
    }
    return [];
  }

  private assertValidName(value: string, label: string): void {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new HttpException(`${label} must not be empty.`, HttpStatus.BAD_REQUEST);
    }
    if (value.length > 255) {
      throw new HttpException(`${label} must be at most 255 characters.`, HttpStatus.BAD_REQUEST);
    }
  }
}

@Controller('rabbitmq')
export class RabbitmqUsersController {
  // esbuild does not emit decorator metadata, so Nest cannot infer constructor
  // types for injection — always inject by an explicit token.
  constructor(@Inject(RabbitmqUsersService) private readonly users: RabbitmqUsersService) {}

  @Auth(RABBITMQ_VIEW_PERMISSION)
  @Get('users/:mqttServerId')
  list(@Param('mqttServerId', ParseMqttServerIdPipe) mqttServerId: number): Promise<RabbitmqUserList> {
    return this.users.listUsers(mqttServerId);
  }

  @Auth(RABBITMQ_MANAGE_PERMISSION)
  @Put('users/:mqttServerId/:username')
  @NotAnMcpTool('Credential flow: sets a broker user password')
  upsert(
    @Param('mqttServerId', ParseMqttServerIdPipe) mqttServerId: number,
    @Param('username') username: string,
    @Body() dto: UpsertRabbitmqUserDto,
  ): Promise<void> {
    return this.users.upsertUser(mqttServerId, username, dto);
  }

  @Auth(RABBITMQ_MANAGE_PERMISSION)
  @Delete('users/:mqttServerId/:username')
  remove(
    @Param('mqttServerId', ParseMqttServerIdPipe) mqttServerId: number,
    @Param('username') username: string,
  ): Promise<void> {
    return this.users.deleteUser(mqttServerId, username);
  }

  @Auth(RABBITMQ_MANAGE_PERMISSION)
  @Put('users/:mqttServerId/:username/permissions')
  setPermissions(
    @Param('mqttServerId', ParseMqttServerIdPipe) mqttServerId: number,
    @Param('username') username: string,
    @Body() dto: RabbitmqPermissionDto,
  ): Promise<void> {
    return this.users.setPermissions(mqttServerId, username, dto);
  }

  @Auth(RABBITMQ_MANAGE_PERMISSION)
  @Delete('users/:mqttServerId/:username/permissions')
  clearPermissions(
    @Param('mqttServerId', ParseMqttServerIdPipe) mqttServerId: number,
    @Param('username') username: string,
    @Query('vhost') vhost?: string,
  ): Promise<void> {
    if (typeof vhost !== 'string' || vhost.length === 0) {
      throw new HttpException('A vhost query parameter is required.', HttpStatus.BAD_REQUEST);
    }
    return this.users.clearPermissions(mqttServerId, username, vhost);
  }
}
