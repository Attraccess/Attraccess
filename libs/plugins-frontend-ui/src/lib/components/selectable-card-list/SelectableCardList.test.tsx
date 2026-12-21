// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SelectableCardList } from './SelectableCardList';

afterEach(cleanup);

const ITEMS = [
  { id: 'a', name: 'Alpha' },
  { id: 'b', name: 'Bravo' },
  { id: 'c', name: 'Charlie' },
];

function Single({
  initial = null,
  allowEmptySelection,
  onChange,
}: {
  initial?: string | null;
  allowEmptySelection?: boolean;
  onChange?: (id: string | null) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(initial);
  return (
    <SelectableCardList
      aria-label="Pick one"
      data-cy="list"
      items={ITEMS}
      getItemId={(item) => item.id}
      getItemTextValue={(item) => item.name}
      getItemDataCy={(item) => `card-${item.id}`}
      isItemDisabled={(item) => item.id === 'c'}
      renderItem={(item) => <span>{item.name}</span>}
      selectionMode="single"
      selectedId={selectedId}
      allowEmptySelection={allowEmptySelection}
      onSelectionChange={(id) => {
        setSelectedId(id);
        onChange?.(id);
      }}
    />
  );
}

function Multiple() {
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  return (
    <SelectableCardList
      aria-label="Pick many"
      items={ITEMS}
      getItemId={(item) => item.id}
      getItemTextValue={(item) => item.name}
      isItemDisabled={(item) => item.id === 'c'}
      renderItem={(item) => <span>{item.name}</span>}
      selectionMode="multiple"
      selectedIds={selectedIds}
      onSelectionChange={setSelectedIds}
    />
  );
}

const option = (name: string) => screen.getByRole('option', { name });

describe('SelectableCardList', () => {
  it('selects the clicked card and exposes it as aria-selected, with no radio or checkbox', async () => {
    const { container } = render(<Single />);
    expect(screen.getByRole('listbox', { name: 'Pick one' })).toHaveAttribute('data-cy', 'list');
    expect(option('Alpha')).toHaveAttribute('aria-selected', 'false');

    await userEvent.click(screen.getByText('Bravo'));

    expect(option('Bravo')).toHaveAttribute('aria-selected', 'true');
    expect(option('Alpha')).toHaveAttribute('aria-selected', 'false');
    expect(option('Bravo')).toHaveAttribute('data-cy', 'card-b');
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(container.querySelector('input')).toBeNull();
  });

  it('keeps the selected card selected when it is clicked again, unless an empty selection is allowed', async () => {
    render(<Single initial="a" />);
    await userEvent.click(option('Alpha'));
    expect(option('Alpha')).toHaveAttribute('aria-selected', 'true');

    cleanup();
    const onChange = vi.fn();
    render(<Single initial="a" allowEmptySelection onChange={onChange} />);
    await userEvent.click(option('Alpha'));
    expect(onChange).toHaveBeenCalledWith(null);
    expect(option('Alpha')).toHaveAttribute('aria-selected', 'false');
  });

  it('moves between cards with the arrow keys of a row, selects with Space or Enter and leaves with Tab', async () => {
    const onChange = vi.fn();
    render(
      <>
        <Single onChange={onChange} />
        <button type="button">after</button>
      </>,
    );
    await userEvent.tab();
    expect(option('Alpha')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(option('Bravo')).toHaveFocus();
    // Moving focus does not select.
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith('b');
    await userEvent.keyboard('{ArrowLeft}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('a');
    expect(option('Alpha')).toHaveAttribute('aria-selected', 'true');
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
  });

  it('toggles cards in multiple mode', async () => {
    render(<Multiple />);
    await userEvent.click(option('Alpha'));
    await userEvent.click(option('Bravo'));
    expect(option('Alpha')).toHaveAttribute('aria-selected', 'true');
    expect(option('Bravo')).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(option('Alpha'));
    expect(option('Alpha')).toHaveAttribute('aria-selected', 'false');
    expect(option('Bravo')).toHaveAttribute('aria-selected', 'true');
  });

  it('selects every card but the disabled ones on select-all in multiple mode', async () => {
    render(<Multiple />);
    await userEvent.click(option('Alpha'));
    await userEvent.keyboard('{Control>}a{/Control}');
    expect(option('Alpha')).toHaveAttribute('aria-selected', 'true');
    expect(option('Bravo')).toHaveAttribute('aria-selected', 'true');
    expect(option('Charlie')).toHaveAttribute('aria-selected', 'false');
  });

  it('cannot select a disabled card', async () => {
    const onChange = vi.fn();
    render(<Single onChange={onChange} />);
    expect(option('Charlie')).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(option('Charlie'));
    expect(onChange).not.toHaveBeenCalled();
    expect(option('Charlie')).toHaveAttribute('aria-selected', 'false');
  });

  it('lays the cards out as a grid of as many columns as fit, one on a narrow screen', () => {
    render(
      <SelectableCardList
        aria-label="Grid"
        items={ITEMS}
        getItemId={(item) => item.id}
        renderItem={(item) => item.name}
        selectionMode="single"
        selectedId={null}
        onSelectionChange={() => undefined}
        minCardWidth="10rem"
      />,
    );
    const list = screen.getByRole('listbox');
    expect(list.className).toContain('grid');
    expect(list.className).not.toContain('flex-col');
    expect(list.style.gridTemplateColumns).toBe('repeat(auto-fill, minmax(min(100%, 10rem), 1fr))');
  });

  it('scrolls inside the given height', () => {
    render(
      <SelectableCardList
        aria-label="Tall"
        items={ITEMS}
        getItemId={(item) => item.id}
        renderItem={(item) => item.name}
        selectionMode="single"
        selectedId={null}
        onSelectionChange={() => undefined}
        maxHeight={120}
      />,
    );
    expect(screen.getByRole('listbox')).toHaveStyle({ maxHeight: '120px' });
    expect(screen.getByRole('listbox').className).toContain('overflow-y-auto');
    // Cards that may shrink are squashed to the ListBox item's minimum height as soon as the list overflows, and the
    // ListBox item's own top margin skews the first row (both seen in a real browser; happy-dom does no layout).
    for (const card of screen.getAllByRole('option')) {
      expect(card.className).toContain('shrink-0');
      expect(card.className).toContain('m-0');
    }
  });
});
