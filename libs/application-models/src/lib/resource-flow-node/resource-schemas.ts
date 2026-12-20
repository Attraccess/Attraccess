import { z } from 'zod';
import { ExternalEffectPolicySchema } from './external-effect-policy';

export const BillingTransactionItemCreateSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  unitPrice: z.number().int().meta({
    isCurrency: true,
  }),
  quantity: z.coerce.number().int().positive().meta({
    overrideWithInput: 'quantity',
  }),
  description: z.string().optional().meta({
    stringVariant: 'multiline',
  }),
  externalReference: z.string().optional().meta({
    overrideWithInput: 'externalReference',
    advanced: true,
  }),
});

export const ResourceActivityTrackActivityNodeDataSchema = z.object({});

export const ResourceOperatingTransitionNodeDataSchema = z.object({});

export const InputResourceActivityNoActivityNodeDataSchema = z.object({
  minInactivityMinutes: z
    .number()
    .int()
    .positive()
    .describe('Duration in minutes that the resource needs to be inactive before this node is triggered'),
});

export const ResourceUsageEndSessionNodeDataSchema = z
  .object({
    target: z.enum(['triggering', 'user', 'all']).default('triggering').meta({
      helpText:
        'Triggering ends the session that started this flow. User ends the session of one person, all ends every running session on the machine.',
    }),
    userId: z.string().optional().meta({
      allowsTemplate: true,
      helpText: 'Only for target "user": the user whose session ends.',
    }),
    notes: z.string().optional().meta({
      allowsTemplate: true,
      stringVariant: 'multiline',
    }),
  })
  .extend(ExternalEffectPolicySchema.shape)
  .optional();
