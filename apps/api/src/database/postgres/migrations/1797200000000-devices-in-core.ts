import { MigrationInterface, QueryRunner } from 'typeorm';
import { convertFlows } from './1797200000000-devices-in-core/convert-flows';
import { lazyEncrypt, readWorld, writeConversion } from './1797200000000-devices-in-core/database';

/**
 * Devices in core (ATT-1575). The MQTT, HTTP and Companion nodes of every flow become device nodes: each resource and
 * each global flow that sends or receives something itself gets devices for it: one for its HTTP requests and one for
 * each MQTT server it uses, never one that mixes them (named after the resource or flow; with several of them, with
 * " (HTTP)", " (MQTT)" or " (MQTT, <server>)" added). Templates and paths after them read the same values from their
 * new places.
 *
 * Variant: this migration still writes the combined shape of the table `custom_device` and the provider `custom` in
 * the nodes, but every row it writes is HTTP only or MQTT only with one server. 1797500000000 turns those rows into the
 * tables `http_device` and `mqtt_device` and the nodes into `http` or `mqtt`, so that logic exists once. A flow whose meaning is not certain is not guessed at: it is stored
 * as it was, encrypted, and stopped until somebody repairs it. Nodes of plugins are removed with their connections.
 */
export class DevicesInCore1797200000000 implements MigrationInterface {
  name = 'DevicesInCore1797200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "custom_device" ("id" uuid NOT NULL, "name" text NOT NULL, "definition" jsonb NOT NULL, ` +
        `"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
        `"updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
        `CONSTRAINT "PK_custom_device" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`ALTER TABLE "flow" ADD "stopped" jsonb`);

    const world = await readWorld(queryRunner);
    await writeConversion(queryRunner, world, convertFlows(world), lazyEncrypt(process.env.AUTH_SESSION_SECRET));
  }

  public async down(): Promise<void> {
    throw new Error(
      'This update cannot be undone: flows were converted to devices. Restore the database backup made before it.',
    );
  }
}
