/**
 * A form's submit handler must call `event.preventDefault()`.
 *
 * Without it the browser submits the form itself when someone presses Enter: the page reloads and everything typed is
 * gone. HeroUI's `Form` does not prevent that either. This rule checks `<form>` and the `Form` of `@heroui/react`
 * (also renamed or through a namespace import), not other components called `Form`. It reports:
 * - a form without `onSubmit` (Enter still submits it);
 * - a handler that does not call `preventDefault()` on its event, or only after an `await`, a `return` or inside a
 *   condition. Handing the event on to another function of the file that does it counts too;
 * - a handler this file does not define, because the rule cannot look into it. Write
 *   `onSubmit={(event) => { event.preventDefault(); submit(); }}` instead.
 */

const FUNCTION_TYPES = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);

const isNode = (value) => value !== null && typeof value === 'object' && typeof value.type === 'string';

/** Whether `test` holds for the node or anything in it, without entering nested functions. */
function containsNode(node, visitorKeys, test) {
  if (test(node)) return true;
  if (FUNCTION_TYPES.has(node.type)) return false;
  return (visitorKeys[node.type] ?? []).some((key) => {
    const child = node[key];
    const children = Array.isArray(child) ? child : [child];
    return children.some((entry) => isNode(entry) && containsNode(entry, visitorKeys, test));
  });
}

/** The expression without wrappers that do not change what is called: `void f()`, `f?.()`, `await f()`, `f() as T`. */
function unwrap(node) {
  let current = node;
  for (;;) {
    if (
      current.type === 'ChainExpression' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'TSAsExpression'
    )
      current = current.expression;
    else if (current.type === 'AwaitExpression' || (current.type === 'UnaryExpression' && current.operator === 'void'))
      current = current.argument;
    else return current;
  }
}

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Submit handlers must call preventDefault(), so Enter does not reload the page.' },
    schema: [],
    messages: {
      missingOnSubmit:
        'Enter submits this form and reloads the page: add onSubmit={(event) => { event.preventDefault(); … }}.',
      missingPreventDefault:
        'This submit handler must call event.preventDefault() first and in every case, or Enter reloads the page and ' +
        'loses what was typed.',
      unresolvedHandler:
        'Cannot see whether this submit handler calls preventDefault(): write ' +
        'onSubmit={(event) => { event.preventDefault(); … }} here.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const heroForms = new Set();
    const heroNamespaces = new Set();

    function isForm(name) {
      if (name.type === 'JSXIdentifier') return name.name === 'form' || heroForms.has(name.name);
      return (
        name.type === 'JSXMemberExpression' &&
        name.object.type === 'JSXIdentifier' &&
        heroNamespaces.has(name.object.name) &&
        name.property.name === 'Form'
      );
    }

    function findVariable(identifier) {
      for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name);
        if (variable) return variable;
      }
      return null;
    }

    /** The function an expression stands for: itself, a variable or function of this file, or a `useCallback` of one. */
    function resolveFunction(expression) {
      const node = unwrap(expression);
      if (FUNCTION_TYPES.has(node.type)) return node;
      if (node.type === 'CallExpression') {
        const name = node.callee.type === 'MemberExpression' ? node.callee.property.name : node.callee.name;
        return name === 'useCallback' && node.arguments[0] ? resolveFunction(node.arguments[0]) : null;
      }
      if (node.type !== 'Identifier') return null;
      const definition = findVariable(node)?.defs[0];
      if (definition?.type === 'FunctionName') return definition.node;
      if (definition?.type === 'Variable' && definition.node.id.type === 'Identifier' && definition.node.init)
        return resolveFunction(definition.node.init);
      return null;
    }

    /** Whether the function calls preventDefault() on its parameter before anything can leave or suspend it. */
    function preventsDefault(fn, parameterIndex = 0, seen = new Set()) {
      const parameter = fn.params[parameterIndex];
      if (parameter?.type !== 'Identifier' || seen.has(fn)) return false;
      seen.add(fn);

      const isEvent = (node) => node?.type === 'Identifier' && node.name === parameter.name;
      const isPrevented = (expression) => {
        const node = unwrap(expression);
        if (node.type === 'SequenceExpression') return node.expressions.some(isPrevented);
        if (node.type !== 'CallExpression') return false;
        const { callee } = node;
        if (callee.type === 'MemberExpression')
          return isEvent(callee.object) && callee.property.name === 'preventDefault';
        const index = node.arguments.findIndex(isEvent);
        const target = index >= 0 && resolveFunction(callee);
        return !!target && preventsDefault(target, index, seen);
      };

      if (fn.body.type !== 'BlockStatement') return isPrevented(fn.body);
      for (const statement of fn.body.body) {
        if (statement.type === 'ExpressionStatement' && isPrevented(statement.expression)) return true;
        if (statement.type === 'ReturnStatement') return !!statement.argument && isPrevented(statement.argument);
        const leaves = (node) => ['ReturnStatement', 'AwaitExpression', 'ThrowStatement'].includes(node.type);
        if (containsNode(statement, sourceCode.visitorKeys, leaves)) return false;
      }
      return false;
    }

    return {
      ImportDeclaration(node) {
        if (node.source.value !== '@heroui/react') return;
        for (const specifier of node.specifiers) {
          if (specifier.type === 'ImportNamespaceSpecifier') heroNamespaces.add(specifier.local.name);
          else if (specifier.type === 'ImportSpecifier' && specifier.imported.name === 'Form')
            heroForms.add(specifier.local.name);
        }
      },
      JSXOpeningElement(node) {
        if (!isForm(node.name)) return;
        const onSubmit = node.attributes.find(
          (attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'onSubmit',
        );
        const handler = onSubmit?.value?.type === 'JSXExpressionContainer' ? onSubmit.value.expression : null;
        if (!handler) {
          context.report({ node, messageId: 'missingOnSubmit' });
          return;
        }
        const fn = resolveFunction(handler);
        if (!fn) context.report({ node: onSubmit, messageId: 'unresolvedHandler' });
        else if (!preventsDefault(fn)) context.report({ node: onSubmit, messageId: 'missingPreventDefault' });
      },
    };
  },
};
