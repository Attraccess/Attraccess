// Pinned authenticated capture supplied by the owner. Not live qualification.
export const fw31OsRelease = `NAME=PTXdist
VERSION="2024.12.0"
ID=ptxdist
VERSION_ID="2024.12.0"
PRETTY_NAME="PTXdist / WAGO-CTL"
ANSI_COLOR="1;34"

PTXDIST_VERSION="2024.12.0"
PTXDIST_BSP_VENDOR="WAGO"
PTXDIST_BSP_NAME="CTL"
PTXDIST_BSP_VERSION="CTL-trunk"
PTXDIST_PLATFORM_NAME="cc100"
PTXDIST_PLATFORM_VERSION="-trunk"
PTXDIST_BUILD_DATE="2026-04-29T14:25:04+0000"
`;
export const fw31Revisions = 'FIRMWARE=04.09.01(31)\n';
/** FW32 04.10.06(32) ships the same os-release as FW31; only REVISIONS differs. */
export const fw32Revisions = 'FIRMWARE=04.10.06(32)\n';
export const fw31Model = 'CC100-751-9301\0';
/**
 * The device-tree compatible lists, NUL-separated and NUL-terminated: the FW28/FW30 images, unchanged in FW31 and FW32
 * (the 751-9402's read from a controller on FW28 and FW31).
 */
export const cc100DeviceTrees = {
  '751-9301': {
    model: fw31Model,
    compatible: 'wago,stm32mp151-cc100-751_9301-1011\0wago,stm32mp151-cc100\0st,stm32mp151\0',
  },
  '751-9401': {
    model: 'CC100-751-9401\0',
    compatible: 'wago,stm32mp151-cc100-751_9301-1013\0wago,stm32mp153-cc100-can\0st,stm32mp153\0',
  },
  // WAGO's device tree names the 751-9402 CC100-751-9401.
  '751-9402': {
    model: 'CC100-751-9401\0',
    compatible: 'wago,stm32mp151-cc100-751_9301-1012\0wago,stm32mp153-cc100-v2\0st,stm32mp153\0',
  },
  '751-9403': {
    model: 'CC100-751-9403\0',
    compatible: 'wago,stm32mp151-cc100-751_9301-1018\0wago,stm32mp153-cc100-dali\0st,stm32mp153\0',
  },
} as const;
export const fw31Compatible = cc100DeviceTrees['751-9301'].compatible;
export const fw28Revisions = 'FIRMWARE=04.06.03(28)\n';
export function fw31IdentityOutput(
  osRelease = fw31OsRelease,
  revisions = fw31Revisions,
  model: string = fw31Model,
  compatible: string = fw31Compatible,
): string {
  return (
    [osRelease, revisions, model, compatible]
      .map((text, i) => `source${i}\n${[...Buffer.from(text)].join(' ')}\n`)
      .join('') + 'complete\n'
  );
}
/** The identity output of a variant's device tree, on FW31 unless `revisions` says otherwise. */
export function cc100IdentityOutput(model: keyof typeof cc100DeviceTrees, revisions = fw31Revisions): string {
  const tree = cc100DeviceTrees[model];
  return fw31IdentityOutput(fw31OsRelease, revisions, tree.model, tree.compatible);
}
