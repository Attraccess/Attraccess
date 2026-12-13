import { useEffect, useState } from 'react';
import type { StoppedFlowDto } from '@attraccess/react-query-client';
import { useFlowCanvasData } from './canvas/useFlowCanvasData';
import { useFlowContext } from './context/index';
import { FlowEditorCanvas } from './FlowEditorCanvas';
import { FlowUnsavedChangesGuard } from './FlowUnsavedChangesGuard';
import type { CheckedDocument } from './repair/flowDocument';
import { RejectedFileRepair } from './repair/RejectedFileRepair';
import { StoppedFlowRepair } from './repair/StoppedFlowRepair';
import { UnsavedRepairBanner } from './repair/UnsavedRepairBanner';

/** The canvas of a flow, or the repair screen for a stopped flow and for a file that cannot be imported. */
export function FlowEditorContent({ stopped }: Readonly<{ stopped: StoppedFlowDto | null }>) {
  const { owner } = useFlowContext();
  const [rejectedFile, setRejectedFile] = useState<CheckedDocument | null>(null);
  // A stopped flow shows its canvas once a repaired version is on it. Saving that version ends the stop.
  const [isRepaired, setIsRepaired] = useState(false);
  const data = useFlowCanvasData({ onFileRejected: setRejectedFile });

  const isStopped = stopped !== null;
  useEffect(() => {
    if (!isStopped) setIsRepaired(false);
  }, [isStopped]);

  const showRepairedFile = (file: CheckedDocument) => {
    data.importCanvas(file);
    setRejectedFile(null);
  };
  const showRepairedFlow = ({ canvas, problems }: CheckedDocument) => {
    if (!canvas) return;
    data.loadCanvas(canvas, problems);
    setIsRepaired(true);
  };

  const guard = <FlowUnsavedChangesGuard isDirty={data.flowHasChanged} />;
  if (rejectedFile) {
    return (
      <>
        {guard}
        <RejectedFileRepair
          owner={owner}
          file={rejectedFile}
          onClose={() => setRejectedFile(null)}
          onShowOnCanvas={showRepairedFile}
        />
      </>
    );
  }
  if (stopped && !isRepaired) {
    return (
      <>
        {guard}
        <StoppedFlowRepair owner={owner} stopped={stopped} onShowOnCanvas={showRepairedFlow} />
      </>
    );
  }

  return (
    <div className="flex h-full flex-col gap-2">
      {guard}
      {isStopped && <UnsavedRepairBanner onBack={() => setIsRepaired(false)} />}
      <div className="min-h-0 flex-1">
        <FlowEditorCanvas
          savedNodes={data.originalFlowData?.nodes}
          isFlowError={data.isFlowError}
          isFlowLoading={data.isFlowLoading}
          saveFailed={data.saveFailed}
          isSaving={data.isSaving}
          canSave={data.flowHasChanged || isStopped}
          onSave={data.save}
          onExport={data.handleExport}
          onImport={data.handleImportClick}
        />
      </div>
    </div>
  );
}
