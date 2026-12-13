import { ResourceFlowNodeType, type FlowRepairProblem } from '@attraccess/application-models';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { deviceRefOf } from '../../../devices/model/node-config';
import { deviceNodeKindOf } from '../../../devices/flow/device-node-kind';
import { DeviceProviderRegistry, DeviceProviderUnavailableError } from '../../../devices/provider-registry.service';
import { flowTemplateError } from '../execution/flow-template';
import { REDACTED, redactFlowData } from '../flow-audit';
import type { FlowOwnerRef } from '../flow-graph.port';
import { ResourceFlowsService, type ValidationError } from '../resource-flows.service';
import { brokenConnections, withNamedHandles, type PortsOf } from './connection-problems';
import { textsOf } from './data-texts';
import {
  documentProblem,
  FLOW_FILE_VERSION,
  readFlowDocument,
  type FlowDocumentCanvas,
  type FlowDocumentNode as Node,
} from './flow-document';
import { formatted, maskedDocument } from './masked-document';
import { replacementOf } from './old-node-types';

type NodeProblem = Pick<FlowRepairProblem, 'code' | 'details'> &
  Partial<Pick<FlowRepairProblem, 'field' | 'expression'>>;

export interface FlowValidation {
  /** The flow as it can be shown and saved; null when the text is not a flow. */
  canvas: FlowDocumentCanvas | null;
  /** The text to show and copy: without login data, and without the words an AI writes around the JSON. */
  document: string;
  problems: FlowRepairProblem[];
}

export interface FlowDocumentTarget {
  owner: FlowOwnerRef;
  /** The flow the document is for; links of a flow to itself name it. */
  flowId?: number;
  canSeeResource: (resourceId: number) => Promise<boolean>;
}

const nameOf = ({ data }: Node): string | null => {
  const name = data.label ?? data.name;
  return typeof name === 'string' && name.trim() !== '' ? name : null;
};

const at = (node: Node, { field = null, expression = null, ...rest }: NodeProblem): FlowRepairProblem => ({
  nodeId: node.id,
  nodeName: nameOf(node),
  nodeType: node.type,
  field,
  expression: expression === null ? null : (redactFlowData(expression) as string),
  ...rest,
});

function shownDocument({ nodes, edges }: FlowDocumentCanvas, isOld: boolean): string {
  const version = isOld ? {} : { version: FLOW_FILE_VERSION };
  return formatted({ ...version, nodes: redactFlowData(nodes), edges });
}

const repeated = (ids: string[]): string[] => [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];

/** The texts of a 400 or 403 without the node they name: the problem names it already. */
function messagesOf(error: BadRequestException | ForbiddenException): string[] {
  const { message } = error.getResponse() as { message: string | string[] };
  return [message].flat().map((text) => text.replace(/^Node [^:]*: /, ''));
}

/**
 * Checks a pasted flow or a flow file before anything is saved: the same checks a saved canvas gets, and everything a
 * flow from elsewhere can get wrong. Nothing is converted.
 */
@Injectable()
export class FlowDocumentValidatorService {
  constructor(
    private readonly rules: ResourceFlowsService,
    private readonly devices: DeviceProviderRegistry,
  ) {}

  async validate(text: string, target: FlowDocumentTarget): Promise<FlowValidation> {
    const document = readFlowDocument(text);
    if (!document.canvas) return { ...document, canvas: null, document: maskedDocument(text) };
    const portsOf = await this.ports();
    const canvas = withNamedHandles(document.canvas, portsOf);
    const problems = [...document.problems, ...this.repeatedIds(canvas)];
    const { owner } = target;
    const context = new Map<string, unknown>(owner.scope === 'resource' ? [['meterResourceId', owner.resourceId]] : []);
    for (const node of canvas.nodes) {
      const found = await this.nodeProblems(node, canvas, target, context);
      problems.push(...found.map((problem) => at(node, problem)));
    }
    const isOld = document.problems.some(({ code }) => code === 'old_file_version');
    return {
      canvas,
      document: shownDocument(canvas, isOld),
      problems: [...problems, ...brokenConnections(canvas, portsOf, nameOf)],
    };
  }

  private async ports(): Promise<PortsOf> {
    const schemas = new Map((await this.rules.getNodeSchemas()).map((schema) => [schema.type as string, schema]));
    return (type) => (replacementOf(type) ? null : (schemas.get(type) ?? null));
  }

  private repeatedIds({ nodes, edges }: FlowDocumentCanvas): FlowRepairProblem[] {
    const message = (kind: string) => (id: string) =>
      documentProblem('not_a_flow', { message: `The ${kind} ID "${id}" is used more than once.` });
    return [
      ...repeated(nodes.map(({ id }) => id)).map(message('node')),
      ...repeated(edges.map(({ id }) => id)).map(message('connection')),
    ];
  }

  private async nodeProblems(
    node: Node,
    canvas: FlowDocumentCanvas,
    target: FlowDocumentTarget,
    context: Map<string, unknown>,
  ): Promise<NodeProblem[]> {
    const replacement = replacementOf(node.type);
    if (replacement) return [{ code: 'old_node_type', details: { replacement } }];
    const errors = await this.rules.validateNodeData(node, context);
    if (errors.some(({ field }) => field === 'type')) return [{ code: 'unknown_node_type', details: {} }];
    const unknownDevice = await this.unknownDevice(node);
    return [
      ...this.wrongKind(node, target.owner),
      ...unknownDevice,
      ...this.settingProblems(node, errors, unknownDevice.length > 0),
      ...this.textProblems(node),
      ...(await this.linkProblems(node, canvas, target)),
    ];
  }

  private wrongKind(node: Node, { scope }: FlowOwnerRef): NodeProblem[] {
    try {
      this.rules.assertNodesSupportScope([node], scope);
      return [];
    } catch (error) {
      if (error instanceof BadRequestException) return [{ code: 'wrong_flow_kind', details: { scope } }];
      throw error;
    }
  }

  /** A device of another installation, or one that was removed. A provider that does not answer now says nothing. */
  private async unknownDevice({ type, data }: Node): Promise<NodeProblem[]> {
    const ref = deviceNodeKindOf(type) && deviceRefOf(data);
    if (!ref) return [];
    try {
      if (await this.devices.describe(ref.provider, ref.deviceId)) return [];
    } catch (error) {
      if (!(error instanceof DeviceProviderUnavailableError)) throw error;
      if (error.reason !== 'provider_missing') return [];
    }
    const providerName = this.devices.get(ref.provider)?.provider.name ?? ref.provider;
    return [{ code: 'unknown_device', field: 'deviceId', details: { ...ref, providerName } }];
  }

  private settingProblems(node: Node, errors: ValidationError[], deviceIsUnknown: boolean): NodeProblem[] {
    const texts = new Map(textsOf(node.data).map(({ field, text }) => [field, text]));
    return errors
      .filter(({ field }) => !(deviceIsUnknown && field === 'deviceId'))
      .map(({ field, message, translations }) => ({
        code: 'invalid_setting',
        field: field === 'data' ? null : field,
        expression: texts.get(field) ?? null,
        details: { message, ...(translations && { messageDe: translations.de }) },
      }));
  }

  private textProblems(node: Node): NodeProblem[] {
    return textsOf(node.data).flatMap(({ field, text }): NodeProblem[] => {
      if (text.includes(REDACTED)) {
        const message = `Replace ${REDACTED}: it stands for login data that is never shown.`;
        return [{ code: 'invalid_setting', field, expression: text, details: { message } }];
      }
      const message = text.includes('{{') ? flowTemplateError(text) : null;
      return message === null ? [] : [{ code: 'broken_template', field, expression: text, details: { message } }];
    });
  }

  private async linkProblems(
    node: Node,
    { nodes }: FlowDocumentCanvas,
    { owner, flowId, canSeeResource }: FlowDocumentTarget,
  ): Promise<NodeProblem[]> {
    if (node.type !== ResourceFlowNodeType.LINK_OUT) return [];
    const others = nodes.filter(({ type }) => type !== ResourceFlowNodeType.LINK_OUT);
    try {
      await this.rules.assertLinkTargets(owner, flowId ?? 0, [...others, node], canSeeResource);
      return [];
    } catch (error) {
      if (!(error instanceof BadRequestException || error instanceof ForbiddenException)) throw error;
      return messagesOf(error).map((message) => ({
        code: 'invalid_setting',
        field: 'targets',
        details: { message },
      }));
    }
  }
}
