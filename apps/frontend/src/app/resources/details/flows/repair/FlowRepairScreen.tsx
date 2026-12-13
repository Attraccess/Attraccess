import { useMemo, useState, type ReactNode } from 'react';
import type { FlowOwner } from '../flowOwner';
import { FixWithAi } from './FixWithAi';
import { formatDocument, type CheckedDocument } from './flowDocument';
import { FlowJsonView } from './FlowJsonView';
import { nodeNamesOf } from './nodeNamesOf';
import { PasteRepairedFlow } from './PasteRepairedFlow';
import { RepairProblemList } from './RepairProblemList';
import { useFlowRepairTranslations } from './useFlowRepairTranslations';

interface Props {
  owner: FlowOwner;
  /** The flow that cannot be used: a stopped one, or the content of a file. */
  source: Pick<CheckedDocument, 'document' | 'problems'>;
  /** Says what is shown here and why. */
  notice: ReactNode;
  /** What can be done besides repairing. */
  actions: ReactNode;
  onShowOnCanvas: (checked: CheckedDocument) => void;
  onHasPastedText: (hasText: boolean) => void;
}

/** Shown instead of the canvas for a flow that cannot run: what is wrong, its JSON, and the ways to repair it. */
export function FlowRepairScreen(props: Readonly<Props>) {
  const { owner, source, notice, actions, onShowOnCanvas, onHasPastedText } = props;
  const { t } = useFlowRepairTranslations();
  const [pasted, setPasted] = useState<CheckedDocument | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const current = pasted ?? source;
  const document = useMemo(() => formatDocument(current.document), [current.document]);
  const nodeNames = useMemo(() => nodeNamesOf(document), [document]);

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-px pb-4" data-cy="flow-repair-screen">
      {notice}
      <div className="flex flex-wrap gap-2">{actions}</div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <RepairProblemList
          title={t(pasted ? 'problems.titleChecked' : 'problems.title')}
          problems={current.problems}
          nodeName={(nodeId) => nodeNames.get(nodeId) ?? null}
          selectedNodeId={selectedNodeId}
          onSelectNode={setSelectedNodeId}
        />
        <FlowJsonView document={document} selectedNodeId={selectedNodeId} />
        <FixWithAi owner={owner} document={document} problems={current.problems} />
        <PasteRepairedFlow
          owner={owner}
          checked={pasted}
          onChecked={(checked) => {
            setPasted(checked);
            setSelectedNodeId(null);
          }}
          onShowOnCanvas={onShowOnCanvas}
          onHasText={onHasPastedText}
        />
      </div>
    </div>
  );
}
