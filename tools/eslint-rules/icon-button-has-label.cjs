/**
 * Icon-only controls need a translated accessible name (Repo care 2026-12-19, Area 12).
 *
 * A screen reader announces an icon-only button as just "button". A HeroUI Tooltip does not help: it only adds
 * aria-describedby, never a name. This rule reports:
 * - `Button`, `ToggleButton`, `DropdownTrigger` and `button` that are icon-only (isIconOnly, a
 *   `buttonVariants({ isIconOnly: true })` class, or no children except icons) and have no aria-label,
 *   aria-labelledby, text child or non-icon element child;
 * - `CloseButton`, `*CloseTrigger` and `RemoveButton` without aria-label or aria-labelledby, whatever their
 *   children: HeroUI gives them an English-only default name.
 * Element names match on their last segment (`Drawer.CloseTrigger` → `CloseTrigger`). Elements with `hidden` or
 * `aria-hidden` are skipped. A JSX spread counts as a name unless `allowSpread` is false.
 */

const CHECKED_WHEN_ICON_ONLY = new Set(['Button', 'ToggleButton', 'DropdownTrigger', 'button']);
const ALWAYS_NEED_LABEL = new Set(['CloseButton', 'RemoveButton']);
const NAME_ATTRIBUTES = new Set(['aria-label', 'aria-labelledby']);
const HIDDEN_ATTRIBUTES = new Set(['hidden', 'aria-hidden']);

/** The last segment of a JSX element name: `Foo.Bar` → `Bar`, `foo:bar` → `bar`. */
function lastNameSegment(name) {
  if (name.type === 'JSXIdentifier') return name.name;
  if (name.type === 'JSXMemberExpression') return name.property.name;
  if (name.type === 'JSXNamespacedName') return name.name.name;
  return '';
}

function attributeName(attribute) {
  if (attribute.name.type === 'JSXNamespacedName')
    return `${attribute.name.namespace.name}:${attribute.name.name.name}`;
  return attribute.name.name;
}

function isEmptyStringValue(value) {
  if (!value) return false;
  const node = value.type === 'JSXExpressionContainer' ? value.expression : value;
  if (node.type === 'Literal') return node.value === '';
  if (node.type === 'TemplateLiteral') return node.expressions.length === 0 && node.quasis[0].value.cooked === '';
  return false;
}

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Icon-only buttons and close/remove controls need a translated aria-label.',
    },
    schema: [
      {
        type: 'object',
        properties: { allowSpread: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    messages: {
      missingName:
        'Icon-only control needs a translated accessible name: add aria-label={t(...)}. A Tooltip is not a name. ' +
        'For a genuine false positive: // eslint-disable-next-line @nx/workspace-icon-button-has-label -- <reason>',
      missingDefaultName: '<{{name}}> has an English-only default accessible name: pass aria-label={t(...)}.',
    },
  },
  create(context) {
    const allowSpread = context.options[0]?.allowSpread ?? true;
    const lucideIcons = new Set();

    function isIconElement(node) {
      if (node.type !== 'JSXElement') return false;
      const name = node.openingElement.name;
      if (lastNameSegment(name).endsWith('Icon')) return true;
      return name.type === 'JSXIdentifier' && lucideIcons.has(name.name);
    }

    /** Whether an expression renders only icons or nothing. */
    function isIconOnlyExpression(node) {
      switch (node.type) {
        case 'JSXElement':
          return isIconElement(node);
        case 'JSXFragment':
          return !hasMeaningfulChildren(node.children);
        case 'ConditionalExpression':
          return isIconOnlyExpression(node.consequent) && isIconOnlyExpression(node.alternate);
        case 'LogicalExpression':
          return node.operator === '&&' && isIconOnlyExpression(node.right);
        case 'Literal':
          return node.value === null || node.value === false || node.value === '';
        case 'Identifier':
          return node.name === 'undefined';
        default:
          return false;
      }
    }

    /** Whether the children give the element a name: text, a non-icon element or a non-icon expression. */
    function hasMeaningfulChildren(children) {
      return children.some((child) => {
        switch (child.type) {
          case 'JSXText':
            return child.value.trim() !== '';
          case 'JSXExpressionContainer':
            return child.expression.type !== 'JSXEmptyExpression' && !isIconOnlyExpression(child.expression);
          case 'JSXElement':
            return !isIconElement(child);
          case 'JSXFragment':
            return hasMeaningfulChildren(child.children);
          default:
            return true;
        }
      });
    }

    return {
      ImportDeclaration(node) {
        if (node.source.value !== 'lucide-react' && !String(node.source.value).startsWith('lucide-react/')) return;
        for (const specifier of node.specifiers) lucideIcons.add(specifier.local.name);
      },
      JSXElement(node) {
        const opening = node.openingElement;
        const name = lastNameSegment(opening.name);
        const alwaysNeedsLabel = ALWAYS_NEED_LABEL.has(name) || name.endsWith('CloseTrigger');
        if (!alwaysNeedsLabel && !CHECKED_WHEN_ICON_ONLY.has(name)) return;

        let hasName = false;
        for (const attribute of opening.attributes) {
          if (attribute.type === 'JSXSpreadAttribute') {
            if (allowSpread) hasName = true;
            continue;
          }
          const attrName = attributeName(attribute);
          if (HIDDEN_ATTRIBUTES.has(attrName)) return;
          if (NAME_ATTRIBUTES.has(attrName) && !isEmptyStringValue(attribute.value)) hasName = true;
        }
        if (hasName) return;

        if (alwaysNeedsLabel) {
          context.report({
            node: opening,
            messageId: 'missingDefaultName',
            data: { name: context.sourceCode.getText(opening.name) },
          });
          return;
        }
        // isIconOnly, an icon-only buttonVariants() class and icon-only children all leave the same question: is there a
        // text or non-icon child to name the control? Without one it needs aria-label.
        if (!hasMeaningfulChildren(node.children)) {
          context.report({ node: opening, messageId: 'missingName' });
        }
      },
    };
  },
};
