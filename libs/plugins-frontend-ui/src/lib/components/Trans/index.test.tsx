import '@testing-library/jest-dom/vitest';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useTranslations } from '../../i18n';
import { I18nTransComponent } from './index';

afterEach(cleanup);
it('renders nested mapped tags and passes interpolation values to the translator', () => {
  const t = vi.fn(
    (_key: string, data?: Record<string, unknown>) => `Hello <strong>${data?.name} <link>link</link></strong>!<break/>`,
  );
  const { container } = render(
    <I18nTransComponent
      i18nKey="greeting"
      values={{ name: 'Maker' }}
      t={t}
      components={{ strong: <strong />, link: <a href="/docs">Placeholder</a>, break: <br /> }}
    />,
  );
  expect(t).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('link', { name: 'link' })).toHaveAttribute('href', '/docs');
  expect(container.querySelector('strong')?.textContent).toBe('Maker link');
  expect(container.querySelector('br')).not.toBeNull();
  expect(container.textContent).toBe('Hello Maker link!');
});
it.each([
  ['plain text', 'plain text'],
  ['<unknown>kept</unknown><empty/>', 'kept'],
  ['before </missing> after', 'before </missing> after'],
  ['<open>trailing', '<open>trailing'],
  ['<a>outer<b>inner</a>', 'outerinner'],
])('preserves readable text for %s', (template, expected) => {
  const { container } = render(<I18nTransComponent i18nKey="test" t={() => template} />);
  expect(container.textContent).toBe(expected);
});

const deleteMessages = {
  message: 'Delete <bold>{{name}}</bold>?',
  pair: '<bold>{{a}}</bold> and {{b}} and {{a}}',
  owner: 'Owned by <bold>{{user.name}}</bold>: {{#each tags}}[{{this}}]{{/each}}',
  plural: { one: '<bold>{{count}}</bold> item: {{name}}', many: '{{count}} items' },
};
const deleteCatalog = { en: deleteMessages, de: deleteMessages };

function renderDeleteMessage(name: string, escapeValues?: boolean) {
  const { result } = renderHook(() =>
    useTranslations(deleteCatalog, escapeValues === undefined ? undefined : { escapeValues }),
  );
  return render(
    <I18nTransComponent i18nKey="message" values={{ name }} t={result.current.t} components={{ bold: <strong /> }} />,
  );
}

it.each([
  ['R&D <Lab>'],
  ['Mac <bold>pwned</bold>'],
  ['evil <alert>x</alert>'],
  ['a <img/> b'],
  ['</bold> closes early'],
])('renders the value %s verbatim inside the mapped tag', (name) => {
  const { container } = renderDeleteMessage(name);
  const strongs = container.querySelectorAll('strong');
  expect(strongs).toHaveLength(1);
  expect(strongs[0].textContent).toBe(name);
  expect(container.textContent).toBe(`Delete ${name}?`);
});

it('renders values as plain text even with a translator that HTML-escapes', () => {
  const { container } = renderDeleteMessage('R&D <Lab>', true);
  expect(container.querySelector('strong')?.textContent).toBe('R&D <Lab>');
  expect(container.textContent).toBe('Delete R&D <Lab>?');
});

it('restores several values, and the same value twice, in their places', () => {
  const { result } = renderHook(() => useTranslations(deleteCatalog));
  const { container } = render(
    <I18nTransComponent
      i18nKey="pair"
      values={{ a: '<bold>A</bold>', b: 'B & <b>' }}
      t={result.current.t}
      components={{ bold: <strong /> }}
    />,
  );
  expect(container.querySelectorAll('strong')).toHaveLength(1);
  expect(container.textContent).toBe('<bold>A</bold> and B & <b> and <bold>A</bold>');
});

it('keeps tag-shaped text in nested object and array values as text', () => {
  const { result } = renderHook(() => useTranslations(deleteCatalog));
  const { container } = render(
    <I18nTransComponent
      i18nKey="owner"
      values={{ user: { name: 'Mac <bold>pwned</bold> <x>' }, tags: ['a<b>', '<bold>z</bold>'] }}
      t={result.current.t}
      components={{ bold: <strong /> }}
    />,
  );
  const strongs = container.querySelectorAll('strong');
  expect(strongs).toHaveLength(1);
  expect(strongs[0].textContent).toBe('Mac <bold>pwned</bold> <x>');
  expect(container.textContent).toBe('Owned by Mac <bold>pwned</bold> <x>: [a<b>][<bold>z</bold>]');
});

it('passes numbers through so plural forms and counts still work', () => {
  const { result } = renderHook(() => useTranslations(deleteCatalog));
  const { container, rerender } = render(
    <I18nTransComponent
      i18nKey="plural"
      values={{ count: 1, name: '<x>' }}
      t={result.current.t}
      components={{ bold: <strong /> }}
    />,
  );
  expect(container.querySelector('strong')?.textContent).toBe('1');
  expect(container.textContent).toBe('1 item: <x>');
  rerender(<I18nTransComponent i18nKey="plural" values={{ count: 3 }} t={result.current.t} />);
  expect(container.textContent).toBe('3 items');
});
