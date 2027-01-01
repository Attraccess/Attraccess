import { render, screen } from '@testing-library/react';
import { PluginSessionStart, PluginSessionStartProvider, type PluginSessionStartProps } from './frontend.session-start';

const fallback = <a href="/resources/7">Open the resource</a>;

it('shows what the host starts sessions with, for the resource of the plugin', () => {
  const onSession = vi.fn();
  const HostStart = ({ resourceId, onSession: started }: PluginSessionStartProps) => (
    <button onClick={started}>Start on {resourceId}</button>
  );
  render(
    <PluginSessionStartProvider component={HostStart}>
      <PluginSessionStart resourceId={7} onSession={onSession} fallback={fallback} />
    </PluginSessionStartProvider>,
  );
  screen.getByRole('button', { name: 'Start on 7' }).click();
  expect(onSession).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('link')).toBeNull();
});

it('shows the fallback of the plugin in a host without it', () => {
  render(<PluginSessionStart resourceId={7} onSession={vi.fn()} fallback={fallback} />);
  expect(screen.getByRole('link', { name: 'Open the resource' })).toBeTruthy();
});

it('is found by another copy of the SDK, as every plugin bundles its own', async () => {
  vi.resetModules();
  const copy = await import('./frontend.session-start');
  expect(copy.PluginSessionStart).not.toBe(PluginSessionStart);
  render(
    <PluginSessionStartProvider component={() => <p>Host start</p>}>
      <copy.PluginSessionStart resourceId={7} onSession={vi.fn()} fallback={fallback} />
    </PluginSessionStartProvider>,
  );
  expect(screen.getByText('Host start')).toBeTruthy();
});
