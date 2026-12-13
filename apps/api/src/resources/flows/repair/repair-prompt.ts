import type { FlowRepairProblem } from '@attraccess/application-models';
import type { DeviceEntry } from './device-catalogue';
import { FLOW_FILE_VERSION } from './flow-document';
import type { NodeEntry } from './node-catalogue';
import { problemText } from './problem-text';

export interface RepairPromptInput {
  scope: 'resource' | 'global';
  /** The flow as JSON, secrets already masked. */
  document: string;
  problems: readonly FlowRepairProblem[];
  /** What the flow should do, in the words of the user. */
  description: string;
  nodes: readonly NodeEntry[];
  devices: readonly DeviceEntry[];
  /** How many devices did not fit. */
  omittedDevices: number;
}

const TEMPLATE_RULES = `- Templates are Handlebars: {{name}} or {{{name}}} (without HTML escaping; use this one in JSON, addresses and topics).
- Each device node puts its result under its own label and leaves everything else as it is. With the label "meter": {{meter.value}}, {{meter.unit}}; the answer to an action with the label "request": {{request.data}}.
- What started the flow stays at the top level: {{resource.id}}, {{resource.name}}, {{user.id}}, {{user.username}}. Values of "processing.set-payload" are at the path given there.
- Functions: json (a value as JSON), add, subtract, multiply, divide (two numbers), scaleDecimal, mapValue, and the usual if, unless, each, with and lookup. No others exist.
- "processing.if" takes a path such as meter.value in "path", without braces.
- Two device nodes that can both run before the same node need different labels.`;

const FORMAT = `Answer with one JSON object and nothing else:
{
  "version": ${FLOW_FILE_VERSION},
  "nodes": [{"id": "…", "type": "…", "position": {"x": 0, "y": 0}, "data": {…settings…}}],
  "edges": [{"id": "…", "source": "node ID", "sourceHandle": "output name", "target": "node ID", "targetHandle": "input name"}]
}
- Keep the ID and position of every node that stays, above all of "link.in" nodes: other flows send to them by ID. Give new nodes a new unique ID.
- Use only node types, settings, outputs, inputs and IDs of devices, parts, states, events and actions that are listed here. Never invent one. If something is missing, say so instead of answering with a flow.
- "[redacted]" stands for login data that was removed. The devices already have their login data: never put any into the flow.`;

const lines = (entries: readonly unknown[]) => entries.map((entry) => JSON.stringify(entry)).join('\n');
const section = (title: string, text: string) => `## ${title}\n\n${text}`;

/** The text a user copies into an AI chat. Attraccess itself calls no AI. */
export function repairPrompt(input: RepairPromptInput): string {
  const { scope, document, problems, description, nodes, devices, omittedDevices } = input;
  const kind =
    scope === 'global' ? 'a global flow, which reacts to all resources' : 'a flow of one resource (a machine or door)';
  const omitted = omittedDevices > 0 ? `\n\n${omittedDevices} more devices are not listed.` : '';
  return [
    `# Task

Attraccess manages machines and doors. Its flows are graphs of nodes: a trigger starts a run, and the run follows the connections. The flow below is ${kind}. It cannot run until its problems are solved. Rewrite it so that it does what it did before, with the node types that exist now. Addresses, topics and logins are no longer in the flow: they belong to devices, and the flow uses their actions, events and states.`,
    section('What the flow should do', description.trim() || '(Describe here what the flow should do.)'),
    section('The flow', `\`\`\`json\n${document}\n\`\`\``),
    section('Problems', problems.map(problemText).join('\n') || 'None known.'),
    section('Node types', `One per line, as JSON.\n\n${lines(nodes)}`),
    section(
      'Available devices',
      `${devices.length > 0 ? `One per line, as JSON.\n\n${lines(devices)}` : 'None.'}${omitted}`,
    ),
    section('Templates and data', TEMPLATE_RULES),
    section('Answer', FORMAT),
  ].join('\n\n');
}
