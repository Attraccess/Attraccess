import { z } from 'zod';

/** The most link hops one run path may make before it fails; guards against flows that send to each other forever. */
export const MAX_LINK_HOPS = 16;

/**
 * How many receivers one run may start in total. Hops only bound the depth: with several targets per send node a loop
 * of flows could still fan out to ever more receivers.
 */
export const MAX_LINK_RECEIVER_RUNS = 256;

/** How many receivers one "Send to flow" node may name; keeps saves and runs bounded. */
export const MAX_LINK_TARGETS = 64;

/** "Receive from flow": the entry point other flows send to. Names need not be unique. */
export const LinkInNodeDataSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
});

export const LinkTargetSchema = z.object({
  flowId: z.number().int().positive(),
  nodeId: z.string().min(1).max(100),
});

export type LinkTarget = z.infer<typeof LinkTargetSchema>;

/**
 * "Send to flow". `fixed` names receive nodes; `byName` (global flows only) sends to every receiver with that name in
 * the flows of the resource the run is for.
 */
export const LinkOutNodeDataSchema = z
  .object({
    mode: z.enum(['fixed', 'byName']).default('fixed'),
    targets: z.array(LinkTargetSchema).max(MAX_LINK_TARGETS).default([]),
    name: z.string().trim().max(100).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.mode === 'fixed' && data.targets.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['targets'], message: 'At least one target is required' });
    }
    if (data.mode === 'byName' && !data.name) {
      ctx.addIssue({ code: 'custom', path: ['name'], message: 'Name is required' });
    }
  });

/**
 * The reach rule of "Send to flow": a global flow (`senderResourceId` null) reaches every flow, a resource flow reaches
 * its own resource's flows and global flows, never another resource's. `receiverResourceId` is null for a global flow.
 */
export function canLinkTo(senderResourceId: number | null, receiverResourceId: number | null): boolean {
  return senderResourceId === null || receiverResourceId === null || receiverResourceId === senderResourceId;
}
