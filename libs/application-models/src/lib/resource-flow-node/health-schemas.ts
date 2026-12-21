import { z } from 'zod';

export const HealthStateOptionEnum = z.enum(['healthy', 'unhealthy']);

export const ResourceHealthHeartbeatNodeDataSchema = z.object({
  identifier: z.string().optional().default('').meta({
    advanced: true,
    helpText: 'Keeps several states of the same resource apart.',
  }),
  // Its help text comes from the editor's translations (config.timeoutSeconds.helpText), so German shows no English.
  timeoutSeconds: z.number().int().positive(),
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
