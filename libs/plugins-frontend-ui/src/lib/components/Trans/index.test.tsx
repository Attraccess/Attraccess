import '@testing-library/jest-dom/vitest';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useTranslations } from '../../i18n';
import { I18nTransComponent } from './index';

afterEach(cleanup);
it('renders nested mapped tags and passes interpolation values to the translator', () => {
  const t = vi.fn(() => 'Hello <strong>bold <link>link</link></strong>!<break/>');
  const { container } = render(
    <I18nTransComponent
      i18nKey="greeting"
      values={{ name: 'Maker' }}
      t={t}
      components={{ strong: <strong />, link: <a href="/docs">Placeholder</a>, break: <br /> }}
    />,
  );
  expect(t).toHaveBeenCalledWith('greeting', { name: expect.not.stringContaining('Maker') });
  expect(screen.getByRole('link', { name: 'link' })).toHaveAttribute('href', '/docs');
  expect(container.querySelector('strong')).toHaveTextContent('bold link');
  expect(container.querySelector('br')).not.toBeNull();
  expect(container.textContent).toBe('Hello bold link!');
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
