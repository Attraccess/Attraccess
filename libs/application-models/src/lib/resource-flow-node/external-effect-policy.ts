import { z } from 'zod';

export const ExternalEffectFailureBehaviorSchema = z
  .enum(['fail-flow', 'failure-output', 'log-and-continue'])
  .default('log-and-continue')
  .meta({
    helpText:
      'fail-flow aborts the triggering operation, failure-output routes the error through the failure handle, and log-and-continue records the error and continues normally.',
  });

export const ExternalEffectPolicySchema = z.object({
  failureBehavior: ExternalEffectFailureBehaviorSchema,
});

export type ExternalEffectFailureBehavior = z.infer<typeof ExternalEffectFailureBehaviorSchema>;
