import type { TFunction } from '@attraccess/plugins-frontend-ui';
import type { FlowRepairProblemDto } from '@attraccess/react-query-client';

interface Options {
  t: TFunction;
  language: string;
  /** The name of a node type in the user's language. */
  nodeTypeName: (type: string) => string;
  /** The name of a node of the flow, null when it has none. */
  nodeName: (nodeId: string) => string | null;
}

type Details = FlowRepairProblemDto['details'];

/** Some codes have a text of their own for one of their details. */
function textKey({ code, details }: FlowRepairProblemDto): string {
  if (code === 'old_node_type' && details.replacement) return 'old_node_typeReplaced';
  if (code === 'old_file_version' && details.version === null) return 'old_file_versionMissing';
  if (code === 'wrong_flow_kind')
    return details.scope === 'global' ? 'wrong_flow_kindGlobal' : 'wrong_flow_kindResource';
  if (code === 'not_a_flow' && details.reason) return `not_a_flow_${details.reason}`;
  return code;
}

function nodeText(nodeId: string, { nodeName }: Options): string {
  const name = nodeName(nodeId);
  return name ? `${name} (${nodeId})` : nodeId;
}

/** Who brings a value: `flowId:nodeId`, or null for what the run started with. */
function sourceText(key: Details[string], options: Options): string {
  const { t } = options;
  if (key === null || key === undefined) return t('problems.source.start');
  return t('problems.source.node', { node: nodeText(String(key).replace(/^\d+:/, ''), options) });
}

function gapsOf({ code, details }: FlowRepairProblemDto, options: Options): Record<string, unknown> {
  const { t, nodeTypeName } = options;
  switch (code) {
    case 'ambiguous_name':
    case 'no_replacement':
    case 'answer_may_set_value':
      return {
        name: details.name && details.name !== '*' ? `"${details.name}"` : t('problems.valueName'),
        first: sourceText(details.first, options),
        second: sourceText(details.second, options),
      };
    case 'old_node_type':
      return { replacement: details.replacement ? nodeTypeName(String(details.replacement)) : '' };
    case 'broken_connection':
      return {
        source: nodeText(String(details.source ?? '?'), options),
        target: nodeText(String(details.target ?? '?'), options),
      };
    default:
      return Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value ?? '?']));
  }
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What the parser said about broken JSON helps to find the place; the other reasons say it all. */
const hasOwnWords = ({ details }: FlowRepairProblemDto) => Boolean(details.reason) && details.reason !== 'not_json';

export function problemMessage({ details }: FlowRepairProblemDto, language: string): string | null {
  const message = (language === 'de' && details.messageDe) || details.message;
  return message ? String(message) : null;
}

export interface RepairProblemText {
  why: string;
  fix: string;
  /** What exactly is wrong, in English when there is no translation; null when `why` says it all. */
  message: string | null;
}

/** Why the node is a problem and what would solve it, in the user's language. */
export function repairProblemText(problem: FlowRepairProblemDto, options: Options): RepairProblemText {
  const key = `codes.${textKey(problem)}`;
  const gaps = gapsOf(problem, options);
  return {
    why: capitalized(options.t(`${key}.why`, gaps)),
    fix: options.t(`${key}.fix`, gaps),
    message: hasOwnWords(problem) ? null : problemMessage(problem, options.language),
  };
}
