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
    expect(list).toHaveClass('grid');
    expect(list).not.toHaveClass('flex-col');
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
    // Rows keep the height of their cards and scroll, instead of shrinking until the cards overlap.
    expect(screen.getByRole('listbox')).toHaveClass('overflow-y-auto', 'auto-rows-max');
    // The ListBox item's own top margin skews the first row of the grid (seen in a real browser; happy-dom does no
    // layout).
    // Neither does it shrink a pressed card: up and down find the next row by exact positions.
    for (const card of screen.getAllByRole('option')) {
      expect(card).toHaveClass('m-0', 'active:transform-none', 'data-[pressed=true]:transform-none');
    }
  });

  it('moves up and down between the rows of the grid, skipping a disabled card', async () => {
    const five = [...ITEMS, { id: 'd', name: 'Delta' }, { id: 'e', name: 'Echo' }];
    // happy-dom does no layout: place the cards in two columns of 200 px, rows of 100 px.
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const index = [...document.querySelectorAll('[role="option"]')].indexOf(this);
      return index < 0
        ? new DOMRect(0, 0, 400, 300)
        : new DOMRect((index % 2) * 200, Math.floor(index / 2) * 100, 190, 90);
    });
    const onChange = vi.fn();
    try {
      render(
        <SelectableCardList
          aria-label="Grid"
          items={five}
          getItemId={(item) => item.id}
          getItemTextValue={(item) => item.name}
          isItemDisabled={(item) => item.id === 'c'}
          renderItem={(item) => item.name}
          selectionMode="single"
          selectedId={null}
          onSelectionChange={onChange}
        />,
      );
      await userEvent.tab();
      expect(option('Alpha')).toHaveFocus();
      // a b / c d / e: below a is the disabled c, so Down lands on e.
      await userEvent.keyboard('{ArrowDown}');
      expect(option('Echo')).toHaveFocus();
      await userEvent.keyboard('{ArrowUp}');
      expect(option('Alpha')).toHaveFocus();
      await userEvent.keyboard('{ArrowRight}{ArrowDown}');
      expect(option('Delta')).toHaveFocus();
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      rect.mockRestore();
    }
  });

  it('shows the selection the caller holds, not its own', async () => {
    const props = {
      'aria-label': 'Controlled',
      items: ITEMS,
      getItemId: (item: (typeof ITEMS)[number]) => item.id,
      getItemTextValue: (item: (typeof ITEMS)[number]) => item.name,
      renderItem: (item: (typeof ITEMS)[number], state: { isSelected: boolean; isDisabled: boolean }) =>
        `${item.name}${state.isSelected ? ' (selected)' : ''}`,
      selectionMode: 'single' as const,
      onSelectionChange: () => undefined,
    };
    const { rerender } = render(<SelectableCardList {...props} selectedId="a" />);
    expect(option('Alpha (selected)')).toHaveAttribute('aria-selected', 'true');
    // The caller ignores the click: nothing changes.
    await userEvent.click(option('Bravo'));
    expect(option('Bravo')).toHaveAttribute('aria-selected', 'false');
    rerender(<SelectableCardList {...props} selectedId="b" />);
    expect(option('Bravo (selected)')).toHaveAttribute('aria-selected', 'true');
    expect(option('Alpha')).toHaveAttribute('aria-selected', 'false');
  });
});
