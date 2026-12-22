import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ConnectionCard } from './ConnectionCard';
import { TlsCard } from './TlsCard';
import { EMPTY_SERVER_FORM, type MqttServerFormValues } from './serverForm';

afterEach(cleanup);

function Fixture({
  showErrors = false,
  initial = {},
}: Readonly<{ showErrors?: boolean; initial?: Partial<MqttServerFormValues> }>) {
  const [values, setValues] = useState<MqttServerFormValues>({ ...EMPTY_SERVER_FORM, ...initial });
  const patch = (change: Partial<MqttServerFormValues>) => setValues((current) => ({ ...current, ...change }));
  return (
    <>
      <ConnectionCard values={values} onChange={patch} showErrors={showErrors} dataCyPrefix="mqtt" />
      <TlsCard values={values} onChange={patch} dataCyPrefix="mqtt" />
      <output>{JSON.stringify(values)}</output>
    </>
  );
}

const port = () => screen.getByLabelText('Port') as HTMLInputElement;

describe('ConnectionCard port', () => {
  it.each(['0', '65536', '99999', '1.5', '-1'])('marks %s as invalid', (value) => {
    render(<Fixture />);
    fireEvent.change(port(), { target: { value } });
    expect(port()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Enter a whole number from 1 to 65535.')).toBeInTheDocument();
  });

  it.each(['1', '1883', '65535'])('accepts %s', (value) => {
    render(<Fixture />);
    fireEvent.change(port(), { target: { value } });
    expect(port()).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('keeps a cleared port invalid once errors are shown', () => {
    render(<Fixture showErrors />);
    fireEvent.change(port(), { target: { value: '' } });
    expect(port()).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('TLS', () => {
  it('shows the TLS card only while TLS is on and keeps drafts when toggling', () => {
    render(<Fixture />);
    expect(screen.queryByLabelText('CA Certificate (Optional)')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Use TLS/SSL' }));
    fireEvent.change(screen.getByLabelText('CA Certificate (Optional)'), { target: { value: 'certificate' } });
    fireEvent.change(screen.getByLabelText('Certificate Hostname (Optional)'), {
      target: { value: 'broker.example.test' },
    });
    expect(screen.queryByText('Unsafe configuration')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Skip certificate verification' }));
    expect(screen.getByText('Unsafe configuration')).toBeInTheDocument();
    expect(JSON.parse(String(screen.getByRole('status').textContent))).toMatchObject({
      useTls: true,
      caCert: 'certificate',
      tlsServername: 'broker.example.test',
      tlsInsecure: true,
    });
    fireEvent.click(screen.getByRole('switch', { name: 'Use TLS/SSL' }));
    expect(screen.queryByLabelText('CA Certificate (Optional)')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Use TLS/SSL' }));
    expect(screen.getByLabelText('CA Certificate (Optional)')).toHaveValue('certificate');
  });
});
