import type { DataSource } from 'typeorm';
import { Flow } from '@attraccess/database-entities';

/** Out of the way of the flow id sequence, so tests can create further flows. */
export const TEST_FLOW_ID = 1000;

/** A resource's enabled flow, for tests that write its nodes and edges directly. */
export async function seedResourceFlow(source: DataSource, resourceId = 1, id = TEST_FLOW_ID): Promise<number> {
  await source.getRepository(Flow).insert({ id, name: 'Main flow', scope: 'resource', resourceId, enabled: true });
  return id;
}
