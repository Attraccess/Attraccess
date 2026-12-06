import { Chip, Input, Label, TextField } from '@heroui/react';
import { ExternalLinkIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, TFunction } from '@attraccess/plugins-frontend-ui';
import { Select } from '../../../../../../../components/select';
import { flowEditorPath, useFlowLinkReceiversQuery } from '../../../flowOwner';
import { useFlowContext } from '../../../context/flowContext';
import { groupReceivers, receiverLabel, resolveTargets, type LinkOutData, type LinkTarget } from './linkReceivers';

interface Props {
  tNodeTranslations: TFunction;
  value: LinkOutData;
  onChange: (value: LinkOutData) => void;
}

const PREFIX = 'nodes.link.out.';

/**
 * The settings of "Send to flow": which receivers the node targets (or, in a global flow, which receiver name), with
 * warnings for targets that would fail the run.
 */
export function LinkOutEditor({ tNodeTranslations: t, value, onChange }: Readonly<Props>) {
  const { owner } = useFlowContext();
  const { data: receivers = [], isLoading } = useFlowLinkReceiversQuery(owner);
  const mode = owner.kind === 'global' ? (value.mode ?? 'fixed') : 'fixed';
  const targets = value.targets ?? [];
  const resolved = resolveTargets(targets, receivers);
  const chosen = new Set(targets.map((target) => `${target.flowId}:${target.nodeId}`));

  const items = groupReceivers(owner, receivers).flatMap((group) => [
    {
      key: `group:${group.key}`,
      label: <span className="font-semibold">{t(`${PREFIX}editor.groups.${group.key}`)}</span>,
    },
    ...group.receivers
      .filter((receiver) => !chosen.has(`${receiver.flowId}:${receiver.nodeId}`))
      .map((receiver) => ({
        key: `${receiver.flowId}:${receiver.nodeId}`,
        label: receiverLabel(receiver, owner),
        textValue: receiverLabel(receiver, owner),
      })),
  ]);
  const headerKeys = items.filter((item) => item.key.startsWith('group:')).map((item) => item.key);

  const setTargets = (next: LinkTarget[]) => onChange({ ...value, targets: next });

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
          {resolved.length === 0 && <p className="text-sm text-default-500">{t(`${PREFIX}editor.noTargets`)}</p>}
          <ul className="flex flex-col gap-2">
            {resolved.map(({ target, receiver, status }) => (
              <li
                key={`${target.flowId}:${target.nodeId}`}
                className="flex flex-col gap-1 rounded-lg border border-default-200 p-2"
                data-cy="link-target"
                data-status={status}
              >
                <div className="flex flex-row items-center justify-between gap-2">
                  <span className="min-w-0 wrap-anywhere text-sm">
                    {receiver ? receiverLabel(receiver, owner) : t(`${PREFIX}editor.unknownReceiver`)}
                  </span>
                  <div className="flex flex-row items-center gap-1">
                    {receiver && (
                      <Link
                        to={flowEditorPath({ resourceId: receiver.resourceId, flowId: receiver.flowId })}
                        target="_blank"
                        className="inline-flex items-center gap-1 text-sm text-accent"
                        aria-label={t(`${PREFIX}editor.goToFlow`, { flow: receiver.flowName })}
                      >
                        <ExternalLinkIcon aria-hidden className="h-4 w-4" />
                        {t(`${PREFIX}editor.goToFlow`, { flow: receiver.flowName })}
                      </Link>
                    )}
                    <Button
                      isIconOnly
                      variant="ghost"
                      aria-label={t(`${PREFIX}editor.remove`)}
                      onPress={() =>
                        setTargets(
                          targets.filter(
                            (other) => !(other.flowId === target.flowId && other.nodeId === target.nodeId),
                          ),
                        )
                      }
                    >
                      <XIcon aria-hidden />
                    </Button>
                  </div>
                </div>
                {status !== 'ok' && !isLoading && (
                  <Chip color="warning" variant="soft" className="self-start">
                    <TriangleAlertIcon aria-hidden className="h-4 w-4" />
                    {status === 'dangling'
                      ? t(`${PREFIX}editor.warnings.dangling`)
                      : t(`${PREFIX}editor.warnings.switchedOff`, { flow: receiver?.flowName ?? '' })}
                  </Chip>
                )}
              </li>
            ))}
          </ul>
          <Select
            aria-label={t(`${PREFIX}editor.add`)}
            placeholder={t(`${PREFIX}editor.add`)}
            // Choosing adds the receiver and leaves the picker empty for the next one.
            value=""
            isLoading={isLoading}
            disabledKeys={headerKeys}
            items={items}
            onChange={(key) => {
              const [flowId, ...nodeId] = key.split(':');
              if (key.startsWith('group:')) return;
              setTargets([...targets, { flowId: Number(flowId), nodeId: nodeId.join(':') }]);
            }}
          />
        </div>
      )}
    </div>
  );
}
