// Conformance fixtures for the standard profiles: endpoint descriptions (server clusters with feature maps, attribute
// and accepted command lists, device types) and the attribute reports such an endpoint sends. Complete, partial,
// malformed, multi-profile and vendor-neutral endpoints.
import type { EndpointClusterInput } from './matching';

export type FixtureReport = { clusterId: number; attributeId: number; value: unknown };
export type EndpointFixture = {
  vendorId: number | null;
  productId: number | null;
  deviceTypeIds: number[];
  clusters: EndpointClusterInput[];
  reports: FixtureReport[];
};

export const cluster = (
  clusterId: number,
  attributeIds: number[],
  featureMap: number | null = 0,
  acceptedCommandIds: number[] = [],
): EndpointClusterInput => ({ clusterId, role: 'server', featureMap, attributeIds, acceptedCommandIds });

const report = (clusterId: number, attributeId: number, value: unknown): FixtureReport => ({
  clusterId,
  attributeId,
  value,
});

/** Electrical Energy Measurement features: imported energy (bit 0) and cumulative energy (bit 2). */
const IMPE_CUME = 0b0101;
/** Power Source features: battery (bit 1) and replaceable (bit 3). */
const BAT_REPLACEABLE = 0b1010;

/** A plug-in unit: On/Off, power, energy and an internal temperature sensor (multi-profile, complete). */
export const SMART_PLUG: EndpointFixture = {
  vendorId: 0x1349,
  productId: 0x0101,
  deviceTypeIds: [0x010a, 0x0510],
  clusters: [
    cluster(0x0006, [0x0000], 0, [0x00, 0x01, 0x02]),
    cluster(0x0090, [0x0004, 0x0005, 0x0008], 0b10),
    cluster(0x0091, [0x0001], IMPE_CUME),
    cluster(0x0402, [0x0000, 0x0001, 0x0002]),
    cluster(0x0003, [0x0000]),
  ],
  reports: [
    report(0x0006, 0x0000, true),
    report(0x0090, 0x0008, 12_500),
    report(0x0090, 0x0004, 230_000),
    report(0x0090, 0x0005, 54),
    report(0x0091, 0x0001, { energy: 12_345_000, startTimestamp: 1_764_720_000, endTimestamp: 1_764_806_400 }),
    report(0x0402, 0x0000, 2_140),
    report(0x0402, 0x0001, -1_000),
    report(0x0402, 0x0002, 8_000),
  ],
};

/** A battery climate sensor: temperature, humidity and battery on one endpoint (multi-profile, complete). */
export const CLIMATE_SENSOR: EndpointFixture = {
  vendorId: 0x1234,
  productId: 0x0042,
  deviceTypeIds: [0x0302, 0x0307, 0x0011],
  clusters: [
    cluster(0x0402, [0x0000, 0x0001, 0x0002]),
    cluster(0x0405, [0x0000, 0x0001, 0x0002]),
    cluster(0x002f, [0x0000, 0x0001, 0x0002, 0x000c, 0x000e, 0x000f], BAT_REPLACEABLE),
  ],
  reports: [
    report(0x0402, 0x0000, 2_140),
    report(0x0402, 0x0001, -4_000),
    report(0x0402, 0x0002, 8_500),
    report(0x0405, 0x0000, 4_550),
    report(0x0405, 0x0001, 0),
    report(0x0405, 0x0002, 10_000),
    report(0x002f, 0x000c, 151),
    report(0x002f, 0x000e, 0),
    report(0x002f, 0x000f, false),
  ],
};

/** The climate sensor without its optional battery percentage and humidity bounds (partial). */
export const PARTIAL_SENSOR: EndpointFixture = {
  ...CLIMATE_SENSOR,
  clusters: [
    cluster(0x0402, [0x0000, 0x0001, 0x0002]),
    cluster(0x0405, [0x0000]),
    cluster(0x002f, [0x0000, 0x0001, 0x0002, 0x000e, 0x000f], BAT_REPLACEABLE),
  ],
  reports: [
    report(0x0402, 0x0000, 2_140),
    report(0x0405, 0x0000, 4_550),
    report(0x002f, 0x000e, 1),
    report(0x002f, 0x000f, true),
  ],
};

/** The smart plug and climate sensor clusters with wrong types, out-of-range values and nulls (malformed). */
export const MALFORMED_DEVICE: EndpointFixture = {
  vendorId: 0x1234,
  productId: 0x0043,
  deviceTypeIds: [0x010a],
  clusters: [
    cluster(0x0006, [0x0000], 0, [0x00, 0x01, 0x02]),
    cluster(0x0402, [0x0000, 0x0001, 0x0002]),
    cluster(0x0405, [0x0000, 0x0001, 0x0002]),
    cluster(0x002f, [0x000c, 0x000e, 0x000f], BAT_REPLACEABLE),
    cluster(0x0091, [0x0001], IMPE_CUME),
  ],
  reports: [
    report(0x0006, 0x0000, true),
    report(0x0402, 0x0000, 'hot'),
    report(0x0405, 0x0000, 20_000),
    report(0x002f, 0x000c, null),
    report(0x002f, 0x000e, 7),
    report(0x002f, 0x000f, false),
    report(0x0091, 0x0001, { energy: 'lots' }),
  ],
};

/** A product nobody lists, without a device type: the same profiles from the same clusters (vendor-neutral). */
export const UNKNOWN_VENDOR_DEVICE: EndpointFixture = {
  vendorId: 0xfff1,
  productId: 0x8000,
  deviceTypeIds: [],
  clusters: [cluster(0x0006, [0x0000], 0, [0x00, 0x01, 0x02]), cluster(0x0045, [0x0000])],
  reports: [report(0x0006, 0x0000, false), report(0x0045, 0x0000, true)],
};

export const CONFORMANCE_FIXTURES = {
  SMART_PLUG,
  CLIMATE_SENSOR,
  PARTIAL_SENSOR,
  MALFORMED_DEVICE,
  UNKNOWN_VENDOR_DEVICE,
} as const;
