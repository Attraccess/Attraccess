import { z } from 'zod';

export const HealthStateOptionEnum = z.enum(['healthy', 'unhealthy']);

export const ResourceHealthHeartbeatNodeDataSchema = z.object({
  identifier: z.string().optional().default('').meta({
    advanced: true,
    helpText: 'Keeps several states of the same resource apart.',
  }),
  timeoutSeconds: z
    .number()
    .int()
    .positive()
    .describe('If no heartbeat is received within this many seconds, the resource is marked unhealthy'),
  unhealthyReason: z.string().optional().default('').meta({
    helpText: 'Reason shown when the heartbeat times out.',
  }),
});

export const ResourceHealthSetNodeDataSchema = z.object({
  identifier: z.string().optional().default('').meta({
    overrideWithInput: 'health.identifier',
    allowsTemplate: true,
    advanced: true,
    helpText: 'Keeps several states of the same resource apart.',
  }),
  status: HealthStateOptionEnum.meta({
    overrideWithInput: 'health.status',
    helpText: 'Whether the resource is healthy or faulty.',
  }),
  reason: z.string().optional().default('').meta({
    overrideWithInput: 'health.reason',
    allowsTemplate: true,
    helpText: 'Optional reason shown to users when the resource is faulty.',
    stringVariant: 'multiline',
  }),
});
