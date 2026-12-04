// A reader's firmware version, with the newer version available for it
// FEATURE: reader tables sort and filter like every other table
import { Chip } from '@heroui/react';
import { ArrowRightIcon } from 'lucide-react';
import type { Attractap, AttractapFirmware } from '@attraccess/react-query-client';

export function FirmwareChip({
  reader,
  firmwares,
}: Readonly<{ reader: Attractap; firmwares: AttractapFirmware[] | undefined }>) {
  const latestFirmware = firmwares?.find(
    (firmware) => firmware.name === reader.firmware.name && firmware.variant === reader.firmware.variant,
  );
  if (!latestFirmware || reader.firmware.version === latestFirmware.version) {
    return <Chip>v{reader.firmware.version}</Chip>;
  }
  return (
    <Chip color="warning">
      <span className="whitespace-nowrap">
        v{reader.firmware.version} <ArrowRightIcon size={14} className="inline" /> v{latestFirmware.version}
      </span>
    </Chip>
  );
}
