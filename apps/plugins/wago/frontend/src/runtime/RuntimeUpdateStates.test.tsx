import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RuntimeUpdateStatus, WagoController } from '../api/client';
import { RuntimeUpdatePhaseLabel } from './RuntimeUpdatePhaseLabel';
import { RuntimeUpdateProgress } from './RuntimeUpdateProgress';
import { RuntimeUpdateSummary } from './RuntimeUpdateSummary';

const installed = `sha256:${'a'.repeat(64)}`;
const rebuilt = `sha256:${'b'.repeat(64)}`;
type Update = NonNullable<RuntimeUpdateStatus['update']>;
const update = (patch: Partial<Update>): Update => ({
  phase: 'current',
  desiredImageId: installed,
  currentImageId: installed,
  desiredRuntimeVersion: '0.3.14',
  previousImageId: installed,
  buildId: 'c'.repeat(40),
  attempt: 0,
  failure: null,
  retryAt: 0,
  ...patch,
});
const status = (patch: Partial<Update>): RuntimeUpdateStatus => ({
  sessionId: 1,
  management: 'managed',
  address: null,
  firmware: null,
  keyFingerprint: null,
  physicalQualification: 'unverified',
  runtime: {
    runningVersion: '0.3.14',
    runningImageId: installed,
    desiredVersion: '0.3.14',
    desiredImageId: installed,
  },
  update: update(patch),
});
const controller = (connectivity: WagoController['connectivity']) =>
  ({ id: 1, connectivity, runtimeVersion: '0.3.14' }) as WagoController;

describe('runtime update states', () => {
  beforeEach(() => useTranslationState.setState({ language: 'en' }));
  afterEach(cleanup);

  it.each([
    { title: 'an unconfirmed runtime', connectivity: 'runtime_check' as const, patch: {}, text: 'Checking software' },
    {
      title: 'a check of the installed runtime',
      connectivity: 'online' as const,
      patch: { phase: 'preparing' as const, verificationOnly: true },
      text: 'Checking software',
    },
    {
      title: 'a skipped same-version rebuild',
      connectivity: 'online' as const,
      patch: { desiredImageId: rebuilt },
      text: 'Up to date (same version; rebuild not installed)',
    },
    { title: 'an unchanged runtime', connectivity: 'online' as const, patch: {}, text: 'Up to date' },
  ])('labels $title', ({ connectivity, patch, text }) => {
    render(
      <p>
        <RuntimeUpdatePhaseLabel status={status(patch)} connectivity={connectivity} />
      </p>,
    );
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('shows no update progress while the installed runtime is only checked', () => {
    render(
      <RuntimeUpdateSummary
        controller={controller('online')}
        status={status({ phase: 'preparing', verificationOnly: true })}
      />,
    );
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Checking software');
  });

  it('shows the installed build of a skipped rebuild instead of looking like a pending update', () => {
    const skipped = status({ desiredImageId: rebuilt });
    render(
      <>
        <RuntimeUpdateSummary controller={controller('online')} status={skipped} />
        <RuntimeUpdateProgress update={skipped.update as Update} />
      </>,
    );
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText('Up to date (same version; rebuild not installed)')).toBeTruthy();
    expect(screen.getByText(installed)).toBeTruthy();
    expect(screen.queryByText(rebuilt)).toBeNull();
  });
});
