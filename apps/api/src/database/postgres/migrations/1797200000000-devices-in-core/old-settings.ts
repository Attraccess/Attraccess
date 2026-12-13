// The rules the old nodes checked their settings with, frozen. A node that broke them still ran, but its failure
// behaviour was ignored.
import { z } from 'zod';
import { HTTP_SEND, MQTT_SEND, MQTT_WAIT, type FlowNode } from './flows';

const failureBehavior = z.enum(['fail-flow', 'failure-output', 'log-and-continue']);
const timeoutSeconds = z.number().int().positive().max(2_147_483).optional();
const completionBehavior = z.enum(['dispatch', 'acknowledged']).optional();
const serverId = z.number().int().positive();
const qos = z.number().min(0).max(2).optional();
const topic = z.string().min(1);

const SCHEMAS: Readonly<Record<string, z.ZodType>> = {
  [HTTP_SEND]: z.object({
    url: z.string().url(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
    headers: z.record(z.string(), z.string()).optional(),
    body: z.string().optional(),
    timeoutSeconds,
    completionBehavior,
    failureBehavior,
  }),
  [MQTT_SEND]: z.object({
    serverId,
    topic,
    payload: z.string().optional(),
    qos,
    retain: z.boolean().optional(),
    completionBehavior,
    acknowledgementTimeoutSeconds: timeoutSeconds,
    responseTopic: z.string().optional(),
    responseTimeoutSeconds: z.number().int().positive().optional(),
    failureBehavior,
  }),
  [MQTT_WAIT]: z.object({
    serverId,
    topic,
    timeoutSeconds: z.number().int().positive(),
    subscribeQos: qos,
    failureBehavior,
  }),
};

/** What an old node did when it failed; null: its branch ended there and the rest of the flow went on. */
export function oldFailureBehavior({ type, data }: Pick<FlowNode, 'type' | 'data'>): string | null {
  return SCHEMAS[type]?.safeParse(data).success ? String(data.failureBehavior) : null;
}
