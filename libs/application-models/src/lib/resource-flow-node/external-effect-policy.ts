import { z } from 'zod';

export const ExternalEffectFailureBehaviorSchema = z
  .enum(['fail-flow', 'failure-output', 'log-and-continue'])
  .default('log-and-continue')
  .meta({
    advanced: true,
    helpText: 'What happens when the action fails.',
  });

export const ExternalEffectPolicySchema = z.object({
  failureBehavior: ExternalEffectFailureBehaviorSchema,
});

export type ExternalEffectFailureBehavior = z.infer<typeof ExternalEffectFailureBehaviorSchema>;
