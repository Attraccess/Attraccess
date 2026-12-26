import type { ReplacementDeviceDto, ReplacementReportDto } from '@attraccess/react-query-client';
import { ReplacePreview } from './ReplacePreview';
import { ReplaceResult } from './ReplaceResult';
import { ZIGBEE_PROVIDER } from './replacePaths';

interface ReplaceOutcomeProps {
  device: { id: string; name: string };
  targetId: string;
  report: ReplacementReportDto;
  /** What the MQTT device looks like, while nobody decided about that. */
  duplicateOf?: ReplacementDeviceDto;
  /** The answer of the change; none when nothing was changed here. */
  applied?: ReplacementReportDto;
  hasActions: boolean;
  dropsIgnoredLoss: boolean;
  onDropsIgnoredLossChange: (drops: boolean) => void;
  isApplying: boolean;
  /** The report is still the one of the choice before. */
  isOutdated: boolean;
  isChecking: boolean;
  onApply: () => void;
  onCancel: () => void;
  onCheckAgain: () => void;
}

/** The result once something was changed or nothing is left to change, and the preview while flows use the device. */
export function ReplaceOutcome({ device, targetId, duplicateOf, applied, ...preview }: Readonly<ReplaceOutcomeProps>) {
  const { report, isOutdated } = preview;
  const stillUsed = report.flows.length + report.hidden.converted + report.hidden.conflicts;
  return (
    <>
      {(applied || stillUsed === 0) && !isOutdated && (
        <ReplaceResult
          device={device}
          target={{ provider: ZIGBEE_PROVIDER, id: targetId }}
          duplicateOf={duplicateOf}
          applied={applied}
          stillUsed={stillUsed}
        />
      )}
      {stillUsed !== 0 && <ReplacePreview {...preview} isDone={applied !== undefined} />}
    </>
  );
}
