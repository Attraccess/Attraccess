import {
  CC100_VARIANTS,
  cc100CompatiblePattern,
  cc100VariantFromDeviceTree,
  type Cc100Model,
  type SupportedCc100Model,
} from '../../shared/cc100-variants';

/** Pinned FW31/FW32 capture: os-release identifies PTXdist, REVISIONS identifies firmware. Both releases ship the same
 * os-release (PTXdist 2024.12.0, CTL); only REVISIONS differs.
 * The owner's source file confirms /sys/firmware/devicetree/base/model (15 bytes). The device tree's first
 * `compatible` entry names the variant's DEVCONF code (see `shared/cc100-variants.ts`).
 * Identity alone does not qualify firmware-specific operations.
 */
const sources = [
  'etc/os-release',
  'etc/REVISIONS',
  'sys/firmware/devicetree/base/model',
  'sys/firmware/devicetree/base/compatible',
];
const lastSource = sources.length - 1;
/** Every firmware Attraccess commissions, oldest first: FW31 and FW32. */
export const CC100_SUPPORTED_FIRMWARE = ['04.09.01(31)', '04.10.06(32)'] as const;
export type Cc100Firmware = (typeof CC100_SUPPORTED_FIRMWARE)[number];

/** For messages: "04.09.01(31) or 04.10.06(32)". */
export const CC100_SUPPORTED_FIRMWARE_TEXT = CC100_SUPPORTED_FIRMWARE.join(' or ');

function isSupportedFirmware(value: string | null | undefined): value is Cc100Firmware {
  return (CC100_SUPPORTED_FIRMWARE as readonly (string | null | undefined)[]).includes(value);
}
const metadata: Record<string, string> = {
  PTXDIST_PLATFORM_NAME: 'cc100',
  VERSION: '2024.12.0',
  VERSION_ID: '2024.12.0',
  PTXDIST_VERSION: '2024.12.0',
  PTXDIST_BSP_VENDOR: 'WAGO',
  PTXDIST_BSP_NAME: 'CTL',
};

// FW31's minimal od has only -b/-v: validate offsets and the final byte count
// before accepting its octal bytes. No strtonum extension is needed by POSIX awk.
const octalAwk = `
function octal(value, result, i) {
  result = 0
  for (i = 1; i <= length(value); i++) result = result * 8 + substr(value, i, 1)
  return result
}
{
  if (terminal || $1 !~ /^[0-7]+$/ || length($1) != 7 || octal($1) != bytes) { invalid = 1; exit 1 }
  if (NF == 1) { terminal = 1; next }
  if (short || NF < 2 || NF > 17) { invalid = 1; exit 1 }
  short = NF < 17
  for (i = 2; i <= NF; i++) {
    if ($i !~ /^[0-3][0-7][0-7]$/ || ++bytes > 8193) { invalid = 1; exit 1 }
    printf "%d ", octal($i)
  }
  printf "\\n"
}
END { exit (invalid || !terminal) }
`;

/** Fixed, bounded, source-framed decimal bytes preserve NUL and read failures.
 * Source contents are never shell code or framing delimiters.
 */
export function wagoCc100IdentityRead(withRoot = false): string {
  // pipefail is explicit, not a property of the caller's POSIX shell. In
  // particular a dd error after valid bytes must never publish "complete".
  const read = `LC_ALL=C; export LC_ALL; dd if="$1" bs=1 count=8193 2>/dev/null | od -b -v | awk '${octalAwk}'`;
  const quotedRead = `'${read.replaceAll("'", "'\\''")}'`;
  return `{ ${sources
    .map(
      (path, i) =>
        `printf 'source${i}\\n' && /bin/bash -o pipefail -c ${quotedRead} bash "${withRoot ? '$root' : ''}/${path}"`,
    )
    .join(' && ')} && printf 'complete\\n'; }`;
}

function parseIdentityFrames(output: string): number[][] | null {
  // Decimal framing stays below the commissioning transport's 64 KiB cap.
  if (output.length + (output.endsWith('\n') ? 0 : 1) > 50000) return null;
  const chunks: number[][] = sources.map(() => []);
  let source = -1;
  let bytes = 0;
  let complete = false;
  for (const line of (output.endsWith('\n') ? output.slice(0, -1) : output).split('\n')) {
    if (complete) return null;
    if (line === `source${source + 1}` && source < lastSource) {
      source++;
      continue;
    }
    if (line === 'complete' && source === lastSource) {
      complete = true;
      continue;
    }
    if (source >= 0 && /^ *$/.test(line)) continue;
    if (source < 0 || !/^ *[0-9]+(?: +[0-9]+)* *$/.test(line)) return null;
    for (const token of line.trim().split(/ +/)) {
      const byte = Number(token);
      if (++bytes > 8192 || byte > 255) return null;
      chunks[source].push(byte);
    }
  }
  if (!complete) return null;
  return chunks;
}

function parseIdentityFields(text: string): Map<string, string> | null {
  if (/[^\n\x20-\x7e]/.test(text)) return null;
  const fields = new Map<string, string>();
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    const match = /^([A-Z][A-Z0-9_]*)=(?:"([^"\\]*)"|([^"\\\s]+))$/.exec(line);
    if (!match || fields.has(match[1])) return null;
    fields.set(match[1], match[2] ?? match[3]);
  }
  return fields;
}

/** What the controller's identity sources say, in the order the checks run. */
export type Cc100Identity =
  | { status: 'supported'; model: SupportedCc100Model; firmware: Cc100Firmware }
  /** The sources could not be read or framed; nothing is known. */
  | { status: 'unreadable' }
  /** Not one of the known model/compatible pairs (or not a CC100 at all). Strings are printable ASCII or null. */
  | { status: 'unrecognised-model'; deviceTreeModel: string | null; compatible: string | null }
  /** A supported variant on firmware other than exactly FW31 or FW32. `firmware` is null when unreadable. */
  | { status: 'unsupported-firmware'; model: SupportedCc100Model; firmware: string | null };

/** A NUL-terminated device-tree string, or null when it is not exactly that. */
function deviceTreeString(text: string): string | null {
  return /^[\x20-\x7e]+\0$/.test(text) ? text.slice(0, -1) : null;
}

/** The first entry of a NUL-separated device-tree string list, or null when the list is malformed. */
function firstDeviceTreeEntry(text: string): string | null {
  return /^(?:[\x20-\x7e]+\0)+$/.test(text) ? text.slice(0, text.indexOf('\0')) : null;
}

/** Bounded printable text for messages; never more than an identity string can legitimately hold. */
function printable(text: string | null): string | null {
  return text && /^[\x20-\x7e]{1,80}$/.test(text) ? text : null;
}

function isSupportedRelease(texts: string[]): boolean {
  for (let i = 0; i < 2; i++) {
    const fields = parseIdentityFields(texts[i]);
    if (!fields) return false;
    if (i === 0) {
      if (!['PTXDIST_PLATFORM_NAME', 'VERSION', 'VERSION_ID'].every((key) => fields.has(key))) return false;
      for (const [key, value] of fields) {
        if (key === 'FIRMWARE' || (metadata[key] !== undefined && metadata[key] !== value)) return false;
      }
    } else {
      if (!isSupportedFirmware(fields.get('FIRMWARE'))) return false;
      if ([...fields.keys()].some((key) => metadata[key] !== undefined)) return false;
    }
  }
  return true;
}

/** The FIRMWARE value of /etc/REVISIONS when it is a plausible WAGO version string, for messages only. */
function reportedFirmware(revisions: string): string | null {
  return /^FIRMWARE="?([0-9A-Za-z.()_-]{1,32})"?$/m.exec(revisions)?.[1] ?? null;
}

/** Reads the framed identity sources. `supported` agrees exactly with the on-device `wagoCc100IdentityCheck`. */
export function readCc100Identity(output: string): Cc100Identity {
  const chunks = parseIdentityFrames(output);
  if (!chunks) return { status: 'unreadable' };
  const texts = chunks.map((chunk) => Buffer.from(chunk).toString('latin1'));
  const deviceTreeModel = deviceTreeString(texts[2]);
  const compatible = firstDeviceTreeEntry(texts[3]);
  const variant =
    deviceTreeModel !== null && compatible !== null && cc100VariantFromDeviceTree(deviceTreeModel, compatible);
  if (!variant) {
    // A known DEVCONF with the wrong model string is a mismatch, not a variant.
    return {
      status: 'unrecognised-model',
      deviceTreeModel: printable(deviceTreeModel ?? texts[2].replace(/\0+$/, '')),
      compatible: printable(compatible ?? texts[3].split('\0')[0]),
    };
  }
  const firmware = reportedFirmware(texts[1]);
  const model: SupportedCc100Model = variant.model;
  if (!isSupportedRelease(texts) || !isSupportedFirmware(firmware))
    return { status: 'unsupported-firmware', model, firmware };
  return { status: 'supported', model, firmware };
}

export function isSupportedCc100Identity(output: string): boolean {
  return readCc100Identity(output).status === 'supported';
}

/** Model/compatible pairs the on-device gates accept, exactly as `cc100VariantFromDeviceTree`. */
const supportedDeviceTrees = Object.values(CC100_VARIANTS)
  .map(
    (variant) =>
      `((model == "${variant.deviceTreeModel}" || model == "CC100-${variant.model}") && compatible ~ /${cc100CompatiblePattern(variant.devconf)}/)`,
  )
  .join(' || ');

const identityAwk = `
function record( at, key, value) {
  if (line == "" || substr(line, 1, 1) == "#") { line = ""; return }
  at = index(line, "="); key = substr(line, 1, at - 1); value = substr(line, at + 1)
  if (!at || key !~ /^[A-Z][A-Z0-9_]*$/ || seen[source, key]++) { invalid = 1; line = ""; return }
  if (value ~ /^"[^"\\\\]*"$/) value = substr(value, 2, length(value) - 2)
  else if (value == "" || value ~ /["\\\\[:space:]]/) invalid = 1
  if (source == 0) {
    if (key == "FIRMWARE") invalid = 1
    ${Object.entries(metadata)
      .map(([key, value]) => `if (key == "${key}" && value != "${value}") invalid = 1`)
      .join('\n    ')}
  } else {
    if (key == "FIRMWARE" && (${CC100_SUPPORTED_FIRMWARE.map((value) => `value == "${value}"`).join(' || ')})) firmware = 1
    if (${Object.keys(metadata)
      .map((key) => `key == "${key}"`)
      .join(' || ')}) invalid = 1
  }
  line = ""
}
BEGIN { source = -1 }
{
  if ((encoded += length($0) + 1) > 50000) { invalid = 1; exit 1 }
  if (complete) { invalid = 1; exit 1 }
  if ($0 == "source" (source + 1) && source < ${lastSource}) { if (source >= 0) record(); source++; next }
  if ($0 == "complete" && source == ${lastSource}) { complete = 1; next }
  if (source >= 0 && $0 ~ /^ *$/) next
  if (source < 0 || $0 !~ /^ *[0-9]+( +[0-9]+)* *$/) { invalid = 1; exit 1 }
  for (i = 1; i <= NF; i++) {
    byte = $i + 0
    if (++bytes > 8192 || byte > 255) { invalid = 1; exit 1 }
    if (source == 2) {
      if (nul || (byte != 0 && (byte < 32 || byte > 126))) { invalid = 1; exit 1 }
      if (byte == 0) nul = 1; else model = model sprintf("%c", byte)
    } else if (source == 3) {
      # NUL-separated list of non-empty printable entries, NUL-terminated; only the first entry is compared.
      if (byte != 0 && (byte < 32 || byte > 126)) { invalid = 1; exit 1 }
      if (byte == 0 && (entry == 0)) { invalid = 1; exit 1 }
      if (byte == 0) { entries++; entry = 0 } else { entry++; if (!entries) compatible = compatible sprintf("%c", byte) }
    } else {
      if (byte != 10 && (byte < 32 || byte > 126)) { invalid = 1; exit 1 }
      if (byte == 10) record(); else line = line sprintf("%c", byte)
    }
  }
}
END { exit !(complete && source == ${lastSource} && (${supportedDeviceTrees}) && nul && entries && !entry && firmware && seen[0,"PTXDIST_PLATFORM_NAME"] && seen[0,"VERSION"] && seen[0,"VERSION_ID"] && !invalid) }
`;

/** Shared by hardware, supervisor, and preparation gates. */
export function wagoCc100IdentityCheck(withRoot = false): string {
  return `${wagoCc100IdentityRead(withRoot)} | LC_ALL=C awk '${identityAwk}'`;
}
