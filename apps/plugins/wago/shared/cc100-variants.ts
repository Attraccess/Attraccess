/**
 * Every current WAGO Compact Controller 100 (CC100) variant and its onboard terminals.
 *
 * Sources: WAGO/cc100-firmware-sdk (FW30-V04.08.09), the device trees of the FW28 and FW30 SD images and the product
 * manuals m0751{9301,9401,9402,9403}. The device tree tells the variants apart: the first `compatible` entry ends in
 * the DEVCONF code, and `model` names the order number (except on the 751-9402, whose firmware reports
 * `CC100-751-9401`, a WAGO bug on FW28 and FW30). The 751-9402/000-001 has the same device tree as the 751-9402.
 *
 * Only the 751-9301 is qualified on hardware. 9401 and 9403 share its documented onboard registers; the 9402 runs its
 * onboard IO through a coprocessor whose interface is not public, so it is detected and refused.
 */
export const CC100_MODELS = ['751-9301', '751-9401', '751-9402', '751-9403'] as const;
export type Cc100Model = (typeof CC100_MODELS)[number];

/** Variants Attraccess commissions. They share the DIN/DOUT register set of the 751-9301 (see `HARDWARE.md`). */
export const SUPPORTED_CC100_MODELS = ['751-9301', '751-9401', '751-9403'] as const satisfies readonly Cc100Model[];
export type SupportedCc100Model = (typeof SUPPORTED_CC100_MODELS)[number];

/** Controllers commissioned before variants were detected are all 751-9301 (storage version 4 backfills them). */
export const LEGACY_CC100_MODEL: SupportedCc100Model = '751-9301';

export type Cc100TerminalKind =
  | 'digital-input'
  | 'digital-output'
  | 'digital-io'
  | 'analog-input'
  | 'analog-output'
  | 'analog-io'
  | 'rtd'
  | 'rs485'
  | 'can'
  | 'dali';

export type Cc100Terminal = {
  /** The terminal name printed on the controller, e.g. `DI1`. */
  readonly name: string;
  /** The connector it sits on, e.g. `X12`. */
  readonly connector: string;
  readonly kind: Cc100TerminalKind;
  /**
   * The configuration-v1 channel of an onboard digital terminal (point `hardwareProfile: '751-9301'`). Only terminals
   * with a channel can be configured; the others are shown as not supported yet.
   */
  readonly channel?: number;
};

export type Cc100Variant = {
  readonly model: Cc100Model;
  /** DEVCONF code: the suffix of the first device-tree `compatible` entry. */
  readonly devconf: string;
  /** The exact `/sys/firmware/devicetree/base/model` string, without its terminating NUL. */
  readonly deviceTreeModel: string;
  /** The first `/sys/firmware/devicetree/base/compatible` entry of the FW28/FW30 images (FW31's is not public). */
  readonly compatible: string;
  readonly supported: boolean;
  readonly terminals: readonly Cc100Terminal[];
};

const range = (count: number, make: (index: number) => Cc100Terminal) =>
  Array.from({ length: count }, (_, i) => make(i));
const digitalOutputs = range(4, (i) => ({ name: `DO${i + 1}`, connector: 'X5', kind: 'digital-output', channel: i }));
const digitalInputs = range(8, (i) => ({
  name: `DI${i + 1}`,
  connector: 'X12',
  kind: 'digital-input',
  channel: i + 4,
}));
const analogInputs = range(2, (i) => ({ name: `AI${i + 1}`, connector: 'X14', kind: 'analog-input' }));
const analogOutputs = range(2, (i) => ({ name: `AO${i + 1}`, connector: 'X6', kind: 'analog-output' }));
const rtdInputs = range(2, (i) => ({ name: `PT${i + 1}`, connector: 'X13', kind: 'rtd' }));
const rs485 = (connector: string, name = 'RS-485'): Cc100Terminal => ({ name, connector, kind: 'rs485' });

/** The DIN/DOUT digital terminals shared by 751-9301, 751-9401 and 751-9403, in configuration-v1 channel order. */
export const CC100_DIGITAL_TERMINALS = [...digitalOutputs, ...digitalInputs] as const;

export const CC100_VARIANTS: Readonly<Record<Cc100Model, Cc100Variant>> = {
  '751-9301': {
    model: '751-9301',
    devconf: '1011',
    deviceTreeModel: 'CC100-751-9301',
    compatible: 'wago,stm32mp151-cc100-751_9301-1011',
    supported: true,
    terminals: [...digitalOutputs, ...digitalInputs, ...analogInputs, ...analogOutputs, ...rtdInputs, rs485('X11')],
  },
  '751-9401': {
    model: '751-9401',
    devconf: '1013',
    deviceTreeModel: 'CC100-751-9401',
    compatible: 'wago,stm32mp151-cc100-751_9301-1013',
    supported: true,
    terminals: [
      ...digitalOutputs,
      ...digitalInputs,
      ...analogInputs,
      ...analogOutputs,
      ...rtdInputs,
      rs485('X11'),
      { name: 'CAN', connector: 'X8', kind: 'can' },
    ],
  },
  '751-9402': {
    model: '751-9402',
    devconf: '1012',
    // WAGO's FW28 and FW30 device trees report the 751-9402 as CC100-751-9401.
    deviceTreeModel: 'CC100-751-9401',
    compatible: 'wago,stm32mp151-cc100-751_9301-1012',
    supported: false,
    terminals: [
      ...range(8, (i) => ({ name: `DIO${i + 1}`, connector: 'X5', kind: 'digital-io' as const })),
      ...range(8, (i) => ({ name: `DI${i + 1}`, connector: 'X12', kind: 'digital-input' as const })),
      ...analogInputs,
      ...range(2, (i) => ({ name: `AIO${i + 1}`, connector: 'X6', kind: 'analog-io' as const })),
      ...rtdInputs,
      rs485('X8', 'RS-485 (X8)'),
      rs485('X11', 'RS-485 (X11)'),
    ],
  },
  '751-9403': {
    model: '751-9403',
    devconf: '1018',
    deviceTreeModel: 'CC100-751-9403',
    compatible: 'wago,stm32mp151-cc100-751_9301-1018',
    supported: true,
    terminals: [
      ...digitalOutputs,
      ...digitalInputs,
      ...analogOutputs,
      ...rtdInputs,
      rs485('X11'),
      { name: 'DALI', connector: 'X14', kind: 'dali' },
    ],
  },
};

export function isCc100Model(value: unknown): value is Cc100Model {
  return typeof value === 'string' && (CC100_MODELS as readonly string[]).includes(value);
}

export function isSupportedCc100Model(value: unknown): value is SupportedCc100Model {
  return typeof value === 'string' && (SUPPORTED_CC100_MODELS as readonly string[]).includes(value);
}

/** A stored model, or the legacy 751-9301 for rows without one. */
export function cc100VariantOf(model: string | null | undefined): Cc100Variant {
  return CC100_VARIANTS[isCc100Model(model) ? model : LEGACY_CC100_MODEL];
}

/** Whether the variant's onboard terminal can be configured: today only the DIN/DOUT digital terminals. */
export function isConfigurableCc100Terminal(terminal: Cc100Terminal): boolean {
  return terminal.channel !== undefined;
}

/**
 * The first `compatible` entry of a CC100 device tree for this DEVCONF code, as a POSIX ERE that both TypeScript and the
 * on-device awk gate use. Only the WAGO vendor prefix, "cc100" and the DEVCONF suffix are fixed, so a renamed SoC prefix
 * in a later firmware does not turn installed controllers away.
 */
export function cc100CompatiblePattern(devconf: string): string {
  return `^wago,[a-z0-9_-]*cc100[a-z0-9_-]*-${devconf}$`;
}

/**
 * The variant whose device tree reports this `model` and first `compatible` entry; null for anything else. The model
 * must be the variant's own (`CC100-<order number>`) or, for the 751-9402, WAGO's known `CC100-751-9401`.
 */
export function cc100VariantFromDeviceTree(model: string, compatible: string): Cc100Variant | null {
  return (
    Object.values(CC100_VARIANTS).find(
      (variant) =>
        new RegExp(cc100CompatiblePattern(variant.devconf)).test(compatible) &&
        (model === variant.deviceTreeModel || model === `CC100-${variant.model}`),
    ) ?? null
  );
}
