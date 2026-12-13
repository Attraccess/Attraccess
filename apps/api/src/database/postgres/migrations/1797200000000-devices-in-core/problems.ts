// What keeps a flow from being converted, in the form the repair screen shows. Secrets never get into it.
import type { FlowRepairProblem, FlowRepairProblemCode } from '@attraccess/application-models';
import { HTTP_SEND } from './flows';
import type { FlowNode } from './flows';

export const MASK = '••••••';

export interface Problem {
  field: string | null;
  expression: string | null;
  code: FlowRepairProblemCode;
  details: FlowRepairProblem['details'];
}

/** Headers that carry a login. */
export const isSecretHeader = (name: string): boolean =>
  /^(proxy-authorization|cookie)$|token|key|secret|auth/i.test(name.trim());

/** `user:password@` of an address. */
export const maskAddress = (url: string): string => url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/?#]*@/i, `$1${MASK}@`);

/** `"password": "…"` and the like inside a text, such as a request body. */
const SECRET_PAIR =
  /("[^"\\]{0,100}(?:pass|secret|token|auth|api[-_]?key|credential)[^"\\]{0,100}"\s{0,10}:\s{0,10})"(?:[^"\\]|\\.)*"/gi;

function shownExpression({ type }: FlowNode, { field, expression: stored }: Problem): string | null {
  const expression = stored && stored.replace(SECRET_PAIR, `$1"${MASK}"`);
  if (expression === null || type !== HTTP_SEND || field === null) return expression;
  if (field === 'url') return maskAddress(expression);
  return field.startsWith('headers.') && isSecretHeader(field.slice('headers.'.length)) ? MASK : expression;
}

const nameOf = ({ data }: FlowNode): string | null => {
  const name = data.name ?? data.label;
  return typeof name === 'string' && name.trim() !== '' ? name : null;
};

export const flowProblem = (node: FlowNode, problem: Problem): FlowRepairProblem => ({
  nodeId: node.id,
  nodeName: nameOf(node),
  nodeType: node.type,
  ...problem,
  expression: shownExpression(node, problem),
});
