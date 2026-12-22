import { z } from 'zod';

export const VariableScopeSchema = z.enum(['flow', 'resource', 'global']);

const VariableKeySchema = z.string().min(1, 'Key is required');

/** A key the node renders as a template when it runs (set and get, not the watches of "Variable changed"). */
const RenderedVariableKeySchema = VariableKeySchema.meta({ allowsTemplate: true });

export const SetVariablesNodeDataSchema = z.object({
  variables: z
    .array(
      z.object({
        key: RenderedVariableKeySchema,
        value: z.string().optional().default('').meta({ allowsTemplate: true, stringVariant: 'multiline' }),
        scope: VariableScopeSchema,
      }),
    )
    .min(1, 'At least one variable is required'),
});

export const GetVariablesNodeDataSchema = z.object({
  variables: z
    .array(
      z.object({
        key: RenderedVariableKeySchema,
        scope: VariableScopeSchema,
        payloadPath: z.string().min(1, 'Payload path is required'),
      }),
    )
    .min(1, 'At least one variable is required'),
});

export const VariableChangedNodeDataSchema = z.object({
  watches: z
    .array(z.object({ key: VariableKeySchema, scope: VariableScopeSchema }))
    .min(1, 'At least one watch is required'),
  source: z.enum(['any', 'exclude-self']).default('any').meta({ advanced: true }),
});
