import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { GrowRow } from './GrowRow';

const row = () => screen.getByRole('listitem', { hidden: true });

describe('GrowRow', () => {
  it('rests without grow or leave flags, so nothing clips its content', () => {
    render(
      <ul>
        <GrowRow>
          <button>Stop</button>
        </GrowRow>
      </ul>,
    );
    expect(row()).not.toHaveAttribute('data-entering');
    expect(row()).not.toHaveAttribute('data-leaving');
    expect(row()).not.toHaveAttribute('inert');
  });

  it('marks a new row as entering, so only it grows in', () => {
    render(
      <ul>
        <GrowRow entering>Row</GrowRow>
      </ul>,
    );
    expect(row()).toHaveAttribute('data-entering', 'true');
  });

  it('makes a leaving row inert instead of only hiding it, so its buttons leave the tab order', () => {
    render(
      <ul>
        <GrowRow leaving entering>
          <button>Stop</button>
        </GrowRow>
      </ul>,
    );
    expect(row()).toHaveAttribute('data-leaving', 'true');
    expect(row()).not.toHaveAttribute('data-entering');
    expect(row()).toHaveAttribute('inert');
    expect(row()).not.toHaveAttribute('aria-hidden');
  });
});
