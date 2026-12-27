import { getExternalEffectFailureBehavior, type FlowNodeRecord } from '@attraccess/application-models';
import type { DeviceControlService } from '../../../devices/flow/device-control.service';
import { deviceFailureKind, runDeviceNode } from './device-node-failure';
import type { NodeExecutionContext, NodeExecutor, NodeProcessingResult } from './node-executor.interface';

/** "Control device": continues once every part did the action, and fails otherwise. */
export class DeviceControlExecutor implements NodeExecutor {
  constructor(private readonly controls: Pick<DeviceControlService, 'control'>) {}

  async execute(node: FlowNodeRecord, input: object, ctx: NodeExecutionContext): Promise<NodeProcessingResult> {
    return runDeviceNode(node, async (label) => {
      const result = await this.controls.control(node.data ?? {}, {
        nodeId: node.id,
        runId: ctx.flowRunId,
        compile: (template) => ctx.compileTemplate(template, input),
        scope: ctx.isTestRun
          ? null
          : {
              attemptId: ctx.originAttemptId ?? null,
              failsFlow: getExternalEffectFailureBehavior(node.type, node.data) === 'fail-flow',
              resourceId: ctx.resourceId ?? null,
              opensDoor: ctx.opensDoor === true,
            },
      });
      return { payload: { ...input, [label]: result }, outputHandle: 'output' };
    });
  }

  getFailureKind = deviceFailureKind;
}
