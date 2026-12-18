// Register paths and bit order: WAGO/cc100-howtos/HowTo_Access_Onboard_IO.
// Counts: https://www.wago.com/global/controllers/compact-controller-100/p/751-9301
// The 751-9401 and 751-9403 device trees enable the same din_spi and dout_drv drivers, so this one register profile
// drives all three (see HARDWARE.md). The 751-9402 has neither driver: its terminals belong to an I/O coprocessor
// reached through shared memory (`CC100_SHARED_MEMORY_CHANNELS`, `shared-memory.ts`). Same channels, other backend.
import { CC100_DIGITAL_PROFILE_ID } from '../../../shared/hardware-profile';
import { SUPPORTED_CC100_MODELS } from '../../../shared/cc100-variants';

export const CC100_DIGITAL_PROFILE = {
  id: CC100_DIGITAL_PROFILE_ID,
  /** Every variant with this register set; their configurable channels are identical (`CC100_DIGITAL_TERMINALS`). */
  models: SUPPORTED_CC100_MODELS,
  /** The minimum firmware generation; 04.09.01(31) and 04.10.06(32) are qualified. */
  firmware: '31',
  registers: {
    input: {
      hostPath: '/sys/devices/platform/soc/44009000.spi/spi_master/spi0/spi0.0/din',
      path: '/run/attraccess-wago/io/din',
      readOnly: true,
    },
    output: {
      hostPath: '/sys/kernel/dout_drv/DOUT_DATA',
      path: '/run/attraccess-wago/io/dout',
      readOnly: false,
    },
  },
  // Flat indices keep the configuration-v1 point address unambiguous.
  channels: [
    ...Array.from({ length: 4 }, (_, bit) => ({
      channel: bit,
      name: `DO${bit + 1}`,
      direction: 'output' as const,
      bit,
    })),
    ...Array.from({ length: 8 }, (_, bit) => ({
      channel: bit + 4,
      name: `DI${bit + 1}`,
      direction: 'input' as const,
      bit,
    })),
  ],
} as const;

/**
 * The 751-9402 coprocessor channel id behind each configuration-v1 channel: DO1..DO4 are X5 DIO1..DIO4 switched to
 * output (output ids 9..12; X5 DIO1..DIO8 are inputs 1..8 and outputs 9..16), DI1..DI8 are X12 DI1..DI8 (21..28).
 * X5 outputs switch the field supply on X5 Uin+; without it they stay off.
 */
export const CC100_SHARED_MEMORY_CHANNELS = CC100_DIGITAL_PROFILE.channels.map((channel) => ({
  channel: channel.channel,
  id: channel.direction === 'output' ? 9 + channel.bit : 21 + channel.bit,
}));
