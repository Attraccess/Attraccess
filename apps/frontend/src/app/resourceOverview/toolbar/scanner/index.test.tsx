import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResourceScanner } from './index';

interface ScannerProps {
  isOpen: boolean;
  title: string;
  findProblem: (text: string) => string | null;
  onScan: (text: string) => void;
}

const scanner = vi.hoisted(() => ({ props: undefined as ScannerProps | undefined }));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  QrScannerModal: (props: ScannerProps) => {
    scanner.props = props;
    return props.isOpen ? <p>{props.title}</p> : null;
  },
}));

function CurrentUrl() {
  const location = useLocation();
  return <output aria-label="Current URL">{location.pathname + location.search}</output>;
}

function open() {
  render(
    <MemoryRouter initialEntries={['/resources']}>
      <ResourceScanner>{(show) => <button onClick={show}>Scan</button>}</ResourceScanner>
      <CurrentUrl />
    </MemoryRouter>,
  );
  expect(screen.queryByText('Scan resource QR code')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
  expect(screen.getByText('Scan resource QR code')).toBeInTheDocument();
  if (!scanner.props) throw new Error('The scanner is not open');
  return scanner.props;
}

afterEach(cleanup);

describe('ResourceScanner', () => {
  it('opens a scanned link of this app', () => {
    const { findProblem, onScan } = open();
    const link = `${window.location.origin}/resources/4?tab=x`;
    expect(findProblem(link)).toBeNull();
    act(() => onScan(link));
    expect(screen.getByRole('status', { name: 'Current URL' })).toHaveTextContent('/resources/4?tab=x');
  });

  it('names what is wrong with other codes', () => {
    const { findProblem } = open();
    expect(findProblem('https://elsewhere.example.com/resources/4')).toBe('Belongs to another address');
    expect(findProblem('just some text')).toBe('Not an Attraccess code');
  });
});
