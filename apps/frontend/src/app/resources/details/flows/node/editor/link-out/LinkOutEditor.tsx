import { useEffect, useMemo } from 'react';
import { Input, Label, TextField } from '@heroui/react';
import { Button, StatusAlert, TFunction } from '@attraccess/plugins-frontend-ui';
import { Select } from '../../../../../../../components/select';
import { useFlowLinkReceiversQuery, useOwnerFlowsQuery } from '../../../flowOwner';
import { useFlowContext } from '../../../context/flowContext';
import {
  groupReceivers,
  receiverLabel,
  resolveTargets,
  withUnsavedReceivers,
  type LinkOutData,
  type LinkTarget,
} from './linkReceivers';
import { LinkTargetRow, type ReceiversState } from './LinkTargetRow';

interface Props {
  tNodeTranslations: TFunction;
  value: LinkOutData;
  onChange: (value: LinkOutData) => void;
}

const PREFIX = 'nodes.link.out.';
const GROUP_PREFIX = 'group:';

/**
 * The settings of "Send to flow": which receivers the node targets (or, in a global flow, which receiver name), with
 * warnings for targets that would fail the run.
 */
export function LinkOutEditor({ tNodeTranslations: t, value, onChange }: Readonly<Props>) {
  const { owner, nodes } = useFlowContext();
  const { data: savedReceivers, isLoading, isError, refetch } = useFlowLinkReceiversQuery(owner);
  const { data: ownerFlows } = useOwnerFlowsQuery(owner);
  const openFlow = ownerFlows?.find((flow) => flow.id === owner.flowId);
  const receivers = useMemo(
    () => withUnsavedReceivers(savedReceivers ?? [], owner, nodes, openFlow),
    [savedReceivers, owner, nodes, openFlow],
  );
  let receiversState: ReceiversState = 'ready';
  if (isError) receiversState = 'error';
  else if (isLoading) receiversState = 'loading';
  const mode = owner.kind === 'global' ? (value.mode ?? 'fixed') : 'fixed';
  const targets = value.targets ?? [];
  const resolved = resolveTargets(targets, receivers);
  const chosen = new Set(targets.map((target) => `${target.flowId}:${target.nodeId}`));

  // "By name" exists in global flows only. A node pasted or imported from a global flow keeps it; turn it into a
  // node with chosen receivers so it can be completed and the flow saved.
  const byNameInResourceFlow = owner.kind === 'resource' && value.mode === 'byName';
  useEffect(() => {
    if (byNameInResourceFlow) onChange({ ...value, mode: 'fixed' });
  }, [byNameInResourceFlow, value, onChange]);

  const items = groupReceivers(owner, receivers).flatMap((group) => {
    const groupLabel = t(`${PREFIX}editor.groups.${group.key}`);
    return [
      {
        key: `${GROUP_PREFIX}${group.key}`,
        label: <span className="font-semibold">{groupLabel}</span>,
        textValue: groupLabel,
      },
      ...group.receivers
        .filter((receiver) => !chosen.has(`${receiver.flowId}:${receiver.nodeId}`))
        .map((receiver) => ({
          key: `${receiver.flowId}:${receiver.nodeId}`,
          label: receiverLabel(receiver, owner),
          textValue: receiverLabel(receiver, owner),
        })),
    ];
  });
  const headerKeys = items.filter((item) => item.key.startsWith(GROUP_PREFIX)).map((item) => item.key);

  const setTargets = (next: LinkTarget[]) => onChange({ ...value, targets: next });
  const removeTarget = (target: LinkTarget) =>
    setTargets(targets.filter((other) => !(other.flowId === target.flowId && other.nodeId === target.nodeId)));

  return (
    <div className="flex flex-col gap-4">
      {owner.kind === 'global' && (
        <Select
          label={t(`${PREFIX}config.mode.label`)}
          value={mode}
          onChange={(next) => onChange({ ...value, mode: next as 'fixed' | 'byName' })}
          items={[
            { key: 'fixed', label: t(`${PREFIX}config.mode.enum.fixed`) },
            { key: 'byName', label: t(`${PREFIX}config.mode.enum.byName`) },
          ]}
        />
      )}

      {mode === 'byName' ? (
        <TextField isRequired value={value.name ?? ''} onChange={(name) => onChange({ ...value, name })}>
          <Label>{t(`${PREFIX}config.name.label`)}</Label>
          <Input />
          <p className="text-sm text-default-500">{t(`${PREFIX}config.name.helpText`)}</p>
        </TextField>
      ) : (
        <div className="flex flex-col gap-3">
          <span className="text-sm font-medium">{t(`${PREFIX}config.targets.label`)}</span>
          {isError && (
            // HeroUI's Alert is presentational: without the role, screen readers do not hear the failure.
            <div role="alert" className="flex flex-col gap-2" data-cy="link-receivers-error">
              <StatusAlert status="danger">{t(`${PREFIX}editor.loadFailed`)}</StatusAlert>
              <Button variant="secondary" className="self-start" onPress={() => void refetch()}>
                {t(`${PREFIX}editor.retry`)}
              </Button>
            </div>
          )}
          {resolved.length === 0 && <p className="text-sm text-default-500">{t(`${PREFIX}editor.noTargets`)}</p>}
          <ul className="flex flex-col gap-2">
            {resolved.map((entry) => (
              <LinkTargetRow
                key={`${entry.target.flowId}:${entry.target.nodeId}`}
                t={t}
                owner={owner}
                resolved={entry}
                receiversState={receiversState}
                onRemove={() => removeTarget(entry.target)}
              />
            ))}
          </ul>
          {!isLoading && !isError && receivers.length === 0 && (
            <p className="text-sm text-default-500" data-cy="link-no-receivers">
              {t(`${PREFIX}editor.noReceivers`)}
            </p>
          )}
          <Select
            aria-label={t(`${PREFIX}editor.add`)}
            placeholder={t(`${PREFIX}editor.add`)}
            // Choosing adds the receiver and leaves the picker empty for the next one.
            value=""
            isLoading={isLoading}
            isDisabled={isError}
            disabledKeys={headerKeys}
            items={items}
            onChange={(key) => {
              if (key.startsWith(GROUP_PREFIX)) return;
              const [flowId, ...nodeId] = key.split(':');
              setTargets([...targets, { flowId: Number(flowId), nodeId: nodeId.join(':') }]);
            }}
          />
        </div>
      )}
    </div>
  );
}
