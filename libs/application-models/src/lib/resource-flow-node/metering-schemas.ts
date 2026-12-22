import { z } from 'zod';

const MeteringTimeoutSecondsSchema = z.number().int().positive().max(600).default(30).meta({
  advanced: true,
  helpText: 'Maximum time to wait for the branch to acknowledge or report, in seconds.',
});

const MeterIdSchema = z.number().int().positive().meta({ helpText: 'Choose a predefined meter on this resource.' });

export const MeteringStartNodeDataSchema = z.object({
  meterId: MeterIdSchema,
  timeoutSeconds: MeteringTimeoutSecondsSchema,
});

export const MeteringCollectNodeDataSchema = z.object({
  meterId: MeterIdSchema,
  timeoutSeconds: MeteringTimeoutSecondsSchema,
  interimIntervalMinutes: z
    .number()
    .int()
    .min(0)
    .max(1440)
    .default(1)
    .meta({ helpText: 'Read the meter at this interval, including outside sessions. 0 disables periodic collection.' }),
  finalAttempts: z.number().int().min(1).max(10).default(3).meta({ advanced: true }),
  finalRetryDelaySeconds: z.number().int().min(0).max(120).default(5).meta({ advanced: true }),
});

export const MeteringReadyNodeDataSchema = z.object({
  meterId: MeterIdSchema,
  baselineValue: z.string().optional().meta({
    allowsTemplate: true,
    helpText: 'Current total of the counter. Leave empty if the start branch resets the counter.',
  }),
  source: z.string().optional().meta({ allowsTemplate: true, advanced: true }),
});

export const MeteringReportNodeDataSchema = z.object({
  meterId: MeterIdSchema,
  mode: z.enum(['total', 'increment']).default('total').meta({
    helpText:
      'A cumulative reading counts the increase since the previous reading. An increment adds the given amount.',
  }),
  value: z
    .string()
    .min(1, 'Value is required')
    .meta({ allowsTemplate: true, helpText: 'A number of zero or more. No unit is converted.' }),
  observedAt: z.string().optional().meta({ allowsTemplate: true, advanced: true }),
  source: z.string().optional().meta({ allowsTemplate: true, advanced: true }),
  usageId: z.string().optional().meta({
    allowsTemplate: true,
    advanced: true,
    helpText:
      'The session the reading belongs to, for a meter measured per session when the flow does not run for a session. Leave empty otherwise.',
  }),
});
