import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Terminal } from './index';

afterEach(cleanup);

it('names the auto-scroll button by what pressing it does and toggles it', () => {
  render(<Terminal logLines={['boot', 'ready']} maxHeight="200px" />);
  expect(screen.getByText('ready')).toBeTruthy();
  const pause = screen.getByRole('button', { name: 'Pause auto-scroll' });
  expect(pause.querySelector('svg')).toBeTruthy();
  fireEvent.click(pause);
  const resume = screen.getByRole('button', { name: 'Resume auto-scroll' });
  expect(resume.className).not.toContain('animate-pulse');
  fireEvent.click(resume);
  expect(screen.getByRole('button', { name: 'Pause auto-scroll' }).className).toContain('animate-pulse');
});
