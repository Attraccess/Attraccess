import type { ScadaMetricType, ScadaMetricValue } from '@attraccess/application-models';
import protobuf from 'protobufjs';

/**
 * The Sparkplug B payload, as far as Attraccess uses it. Field numbers and types are those of the Eclipse Tahu
 * `sparkplug_b.proto` (`org.eclipse.tahu.protobuf.Payload`); metrics carry names, never aliases or templates. The
 * compliance test decodes what this writes with the Tahu reference library.
 */
const root = protobuf.Root.fromJSON({
  nested: {
    // Tahu's schema is proto2. protobufjs reads JSON types as proto3 unless told, which drops zeroes, "seq": 0 included.
    Metric: {
      edition: 'proto2',
      oneofs: {
        value: { oneof: ['intValue', 'longValue', 'floatValue', 'doubleValue', 'booleanValue', 'stringValue'] },
      },
      fields: {
        name: { type: 'string', id: 1 },
        alias: { type: 'uint64', id: 2 },
        timestamp: { type: 'uint64', id: 3 },
        datatype: { type: 'uint32', id: 4 },
        isNull: { type: 'bool', id: 7 },
        intValue: { type: 'uint32', id: 10 },
        longValue: { type: 'uint64', id: 11 },
        floatValue: { type: 'float', id: 12 },
        doubleValue: { type: 'double', id: 13 },
        booleanValue: { type: 'bool', id: 14 },
        stringValue: { type: 'string', id: 15 },
      },
    },
    Payload: {
      edition: 'proto2',
      fields: {
        timestamp: { type: 'uint64', id: 1 },
        metrics: { rule: 'repeated', type: 'Metric', id: 2 },
        seq: { type: 'uint64', id: 3 },
      },
    },
  },
});

const Payload = root.lookupType('Payload');

export const SPARKPLUG_DATA_TYPES: Record<ScadaMetricType, number> = {
  Int32: 3,
  Int64: 4,
  UInt64: 8,
  Double: 10,
  Boolean: 11,
  String: 12,
  DateTime: 13,
};

export interface SparkplugMetric {
  name: string;
  type: ScadaMetricType;
  /** Null is sent as `is_null`; DateTime values are UTC milliseconds. */
  value: ScadaMetricValue;
}

export interface SparkplugPayload {
  timestamp: number;
  metrics: SparkplugMetric[];
  /** Left out of NDEATH only. */
  seq?: number;
}

/** A 64 bit integer in two's complement, as protobufjs takes it. */
function toLong(value: number): { low: number; high: number; unsigned: boolean } {
  const bits = BigInt.asUintN(64, BigInt(Math.trunc(value)));
  return {
    low: Number(BigInt.asIntN(32, bits)),
    high: Number(BigInt.asIntN(32, bits >> BigInt(32))),
    unsigned: true,
  };
}

function valueField({ type, value }: SparkplugMetric): Record<string, unknown> {
  if (value === null) return { isNull: true };
  switch (type) {
    case 'Boolean':
      return { booleanValue: Boolean(value) };
    case 'Int32':
      return { intValue: Number(value) >>> 0 };
    case 'Int64':
    case 'UInt64':
    case 'DateTime':
      return { longValue: toLong(Number(value)) };
    case 'Double':
      return { doubleValue: Number(value) };
    case 'String':
      return { stringValue: String(value) };
  }
}

export function encodePayload({ timestamp, metrics, seq }: SparkplugPayload): Buffer {
  const message = Payload.fromObject({});
  Object.assign(message, {
    timestamp: toLong(timestamp),
    metrics: metrics.map((metric) => ({
      name: metric.name,
      timestamp: toLong(timestamp),
      datatype: SPARKPLUG_DATA_TYPES[metric.type],
      ...valueField(metric),
    })),
    ...(seq === undefined ? {} : { seq: toLong(seq) }),
  });
  return Buffer.from(Payload.encode(message).finish());
}

/** The boolean metrics of a command payload by name; all Attraccess accepts is `Node Control/Rebirth`. */
export function decodeCommand(buffer: Buffer): { name: string; booleanValue: boolean | null }[] {
  const decoded = Payload.decode(buffer) as unknown as {
    metrics?: { name?: string; booleanValue?: boolean }[];
  };
  return (decoded.metrics ?? []).map((metric) => ({
    name: metric.name ?? '',
    // protobufjs sets only the member of a oneof that was sent on the decoded message itself.
    booleanValue: Object.prototype.hasOwnProperty.call(metric, 'booleanValue') ? Boolean(metric.booleanValue) : null,
  }));
}
