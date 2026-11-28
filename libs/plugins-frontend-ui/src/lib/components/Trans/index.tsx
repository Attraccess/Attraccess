import React, { useMemo } from 'react';
import { TFunction } from '../../i18n';

interface TransProps {
  // Accepted for API parity and ignored; pass `count` inside `values` to select a plural form.
  count?: number;
  i18nKey: string;
  values?: Record<string, unknown>;
  components?: Record<string, React.ReactNode>;
  t: TFunction;
}

type ParsedNode =
  { type: 'text'; text: string } | { type: 'tag'; name: string; children: ParsedNode[]; selfClosing: boolean };

function parseTemplateToTree(template: string): ParsedNode[] {
  const root: { children: ParsedNode[] } = { children: [] };
  const stack: Array<{ name: string; children: ParsedNode[] }> = [];
  const tagRegex = /<\/?([a-zA-Z0-9_]+)\s*\/?\s*>/g;
  let lastIndex = 0;

  const getCurrentChildren = () => (stack.length === 0 ? root.children : stack[stack.length - 1].children);

  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(template)) !== null) {
    const fullMatch = match[0];
    const tagName = match[1];
    const isClosing = fullMatch.startsWith('</');
    const isSelfClosing = /\/>\s*$/.test(fullMatch) || (!isClosing && fullMatch.endsWith('/>'));

    if (match.index > lastIndex) {
      const text = template.slice(lastIndex, match.index);
      if (text) {
        getCurrentChildren().push({ type: 'text', text });
      }
    }

    if (isSelfClosing && !isClosing) {
      getCurrentChildren().push({ type: 'tag', name: tagName, children: [], selfClosing: true });
    } else if (isClosing) {
      // Pop until matching tag is found
      let foundIndex = -1;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].name === tagName) {
          foundIndex = i;
          break;
        }
      }
      if (foundIndex === -1) {
        // Treat unmatched closing as text
        getCurrentChildren().push({ type: 'text', text: fullMatch });
      } else {
        // Close all open tags until foundIndex
        for (let i = stack.length - 1; i >= foundIndex; i -= 1) {
          const open = stack.pop() as { name: string; children: ParsedNode[] };
          const node: ParsedNode = { type: 'tag', name: open.name, children: open.children, selfClosing: false };
          if (i === foundIndex) {
            getCurrentChildren().push(node);
          } else {
            // This should not generally happen with well-formed templates; nest improperly closed tags
            const parentChildren = stack.length === 0 ? root.children : stack[stack.length - 1].children;
            parentChildren.push(node);
          }
        }
      }
    } else {
      // opening tag
      stack.push({ name: tagName, children: [] });
    }

    lastIndex = tagRegex.lastIndex;
  }

  if (lastIndex < template.length) {
    const text = template.slice(lastIndex);
    if (text) {
      getCurrentChildren().push({ type: 'text', text });
    }
  }

  // Close any remaining open tags by treating them as text (to avoid swallowing content)
  while (stack.length > 0) {
    const dangling = stack.pop() as { name: string; children: ParsedNode[] };
    root.children.push({
      type: 'text',
      text: `<${dangling.name}>${dangling.children.map((c) => (c as { text: string }).text || '').join('')}`,
    });
  }

  return root.children;
}

// Private-use characters never occur in catalog markup, so a token cannot form or break a tag.
const TOKEN_START = '\uE000';
const TOKEN_END = '\uE001';
const TOKEN_PATTERN = new RegExp(`${TOKEN_START}(\\d+)${TOKEN_END}`, 'g');

interface ShieldedValues {
  data?: Record<string, unknown>;
  originals: string[];
}

/**
 * Replaces every non-empty string value, also inside plain objects and arrays (`{{user.name}}`, `{{#each}}`), with a
 * token, so tag-shaped text in a value (a name such as `R&D <Lab>`) is never parsed as markup. The tokens are swapped
 * back into text nodes after parsing, so values always render as plain React text, whatever escaping the translator
 * applies. Templates may only insert such values, not compare or transform them: a helper would see the token.
 */
function shieldValues(values?: Record<string, unknown>): ShieldedValues {
  if (!values) {
    return { data: values, originals: [] };
  }
  const originals: string[] = [];
  const shield = (value: unknown): unknown => {
    if (typeof value === 'string') {
      if (value === '') {
        return value;
      }
      originals.push(value);
      return `${TOKEN_START}${originals.length - 1}${TOKEN_END}`;
    }
    if (Array.isArray(value)) {
      return value.map(shield);
    }
    if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, shield(nested)]));
    }
    return value;
  };
  return { data: shield(values) as Record<string, unknown>, originals };
}

function restoreValues(text: string, originals: string[]): string {
  return text.replace(TOKEN_PATTERN, (token, index: string) => originals[Number(index)] ?? token);
}

function renderParsedNodes(
  nodes: ParsedNode[],
  originals: string[],
  components?: Record<string, React.ReactNode>,
  keyPrefix = 'k',
): React.ReactNode[] {
  const rendered: React.ReactNode[] = [];
  nodes.forEach((node, index) => {
    const key = `${keyPrefix}-${index}`;
    if (node.type === 'text') {
      rendered.push(restoreValues(node.text, originals));
      return;
    }

    const provided = components?.[node.name];
    if (React.isValidElement(provided)) {
      if (node.selfClosing) {
        rendered.push(React.cloneElement(provided, { key }));
      } else {
        const children = renderParsedNodes(node.children, originals, components, key);
        rendered.push(React.cloneElement(provided, { key }, children));
      }
      return;
    }

    // If no component provided for this tag, just render its children (drop the tag wrapper)
    if (node.selfClosing) {
      // nothing to render for a self-closing tag without mapping
      return;
    }
    rendered.push(...renderParsedNodes(node.children, originals, components, key));
  });
  return rendered;
}

export function I18nTransComponent(props: TransProps) {
  const { i18nKey, values, components, t } = props;

  const shielded = useMemo(() => shieldValues(values), [values]);
  const translation = useMemo(() => t(i18nKey, shielded.data), [t, i18nKey, shielded]);
  const tree = useMemo(() => parseTemplateToTree(translation), [translation]);
  return useMemo(() => renderParsedNodes(tree, shielded.originals, components), [tree, shielded, components]);
}
