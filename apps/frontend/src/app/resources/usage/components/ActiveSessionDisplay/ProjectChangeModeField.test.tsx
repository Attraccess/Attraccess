import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ProjectChangeMode, ResourceUsage } from '@attraccess/react-query-client';
import { ProjectChangeModeField } from './ProjectChangeModeField';

const billing = vi.hoisted(() => ({ charging: 'continue' }));

const license = vi.hoisted(() => ({ billing: 'licensed' }));
vi.mock('../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: license.billing, refusal: null }),
}));

vi.mock('@attraccess/react-query-client', () => ({
  ProjectChangeMode: { WHOLE_SESSION: 'whole-session', SPLIT: 'split' },
  ProjectSwitchCharging: { NEW_SESSION: 'new-session' },
  useGetResourceBillingConfiguration: () => ({ data: { configuration: { projectSwitchCharging: billing.charging } } }),
}));

const NOW = new Date(2026, 10, 28, 20, 0);
type Project = { id: number; name: string } | null;

interface MountOptions {
  startTime?: Date;
  previousUsageId?: number | null;
  project?: Project;
  target?: string | null;
  mode?: ProjectChangeMode;
}

const mount = ({
  startTime = new Date(2026, 10, 28, 18, 37),
  previousUsageId = null,
  project = null,
  target = undefined,
  mode = ProjectChangeMode.WHOLE_SESSION,
}: MountOptions) =>
  render(
    <ProjectChangeModeField
      resourceId={11}
      usage={{ id: 22, previousUsageId, startTime: startTime.toISOString(), project } as unknown as ResourceUsage}
      targetProjectName={target}
      value={mode}
      onChange={vi.fn()}
      isDisabled={false}
    />,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  billing.charging = 'continue';
  license.billing = 'licensed';
});
afterEach(() => vi.useRealTimers());

describe('what moving the whole session of a continuation covers', () => {
  // The running record starts at the last split. A later whole move changes the project too, but not that time.
  it.each([
    ['en', new Date(2026, 10, 28, 18, 37), /since the last split at 06:37\sPM, and from now on/],
    ['en', new Date(2026, 10, 27, 18, 37), /since the last split on 11\/27\/2026 at 06:37\sPM, and from now on/],
    ['de', new Date(2026, 10, 28, 18, 37), /seit der letzten Aufteilung um 18:37 und alles ab jetzt/],
    ['de', new Date(2026, 10, 27, 18, 37), /seit der letzten Aufteilung am 27\.11\.2026 um 18:37 und alles ab jetzt/],
  ] as const)('names the last split in %s (started %s)', (language, startTime, expected) => {
    useTranslationState.setState({ language });
    mount({ startTime, previousUsageId: 21 });

    expect(screen.getByText(expected)).toBeInTheDocument();
  });
});

describe('the project each choice names', () => {
  const rocket = { id: 7, name: 'Rocket' };

  it.each([
    [
      'en',
      'R&D',
      'Everything used in this session so far, and from now on, is booked to R&D.',
      'Usage so far stays on Rocket and is billed now; the session continues under R&D.',
    ],
    [
      'en',
      null,
      'Everything used in this session so far, and from now on, is no longer booked to a project.',
      'Usage so far stays on Rocket and is billed now; the session continues without a project.',
    ],
    [
      'en',
      undefined,
      'Everything used in this session so far, and from now on, is booked to the new project.',
      'Usage so far stays on Rocket and is billed now; the session continues under the new project.',
    ],
    [
      'de',
      'R&D',
      'Alles, was in dieser Sitzung bisher genutzt wurde, und alles ab jetzt wird R&D zugeordnet.',
      'Die bisherige Nutzung bleibt bei Rocket und wird jetzt abgerechnet; die Sitzung läuft unter R&D weiter.',
    ],
    [
      'de',
      null,
      'Alles, was in dieser Sitzung bisher genutzt wurde, und alles ab jetzt wird keinem Projekt mehr zugeordnet.',
      'Die bisherige Nutzung bleibt bei Rocket und wird jetzt abgerechnet; die Sitzung läuft ohne Projekt weiter.',
    ],
    [
      'de',
      undefined,
      'Alles, was in dieser Sitzung bisher genutzt wurde, und alles ab jetzt wird dem neuen Projekt zugeordnet.',
      'Die bisherige Nutzung bleibt bei Rocket und wird jetzt abgerechnet; die Sitzung läuft unter dem neuen Projekt weiter.',
    ],
  ] as const)('in %s, moving to %j', (language, target, whole, split) => {
    useTranslationState.setState({ language });
    mount({ project: rocket, target });

    expect(screen.getByText(whole)).toBeInTheDocument();
    expect(screen.getByText(split)).toBeInTheDocument();
  });

  it.each([
    ['en', 'Usage so far stays without a project and is billed now; the session continues under Boat.'],
    [
      'de',
      'Die bisherige Nutzung bleibt ohne Projekt und wird jetzt abgerechnet; die Sitzung läuft unter Boat weiter.',
    ],
  ] as const)('in %s, says that a session without a project keeps none for the part so far', (language, split) => {
    useTranslationState.setState({ language });
    mount({ target: 'Boat' });

    expect(screen.getByText(split)).toBeInTheDocument();
  });

  it.each([
    ['en', /since the last split at 06:37\sPM, and from now on, is no longer booked to a project\. Earlier parts/],
    ['de', /seit der letzten Aufteilung um 18:37 und alles ab jetzt wird keinem Projekt mehr zugeordnet\. Frühere/],
  ] as const)('in %s, names "No project" for a continuation too', (language, whole) => {
    useTranslationState.setState({ language });
    mount({ project: rocket, target: null, previousUsageId: 21 });

    expect(screen.getByText(whole)).toBeInTheDocument();
  });
});

describe('without billing', () => {
  it.each([
    ['en', 'Usage so far stays on Rocket; the session continues under R&D.'],
    ['de', 'Die bisherige Nutzung bleibt bei Rocket; die Sitzung läuft unter R&D weiter.'],
  ] as const)('in %s, does not say that the part so far is billed', (language, split) => {
    license.billing = 'unlicensed';
    useTranslationState.setState({ language });
    mount({ project: { id: 7, name: 'Rocket' }, target: 'R&D' });

    expect(screen.getByText(split)).toBeInTheDocument();
  });

  it('does not mention billing for a session without a project either', () => {
    license.billing = 'unlicensed';
    useTranslationState.setState({ language: 'en' });
    mount({ target: 'Boat' });

    expect(
      screen.getByText('Usage so far stays without a project; the session continues under Boat.'),
    ).toBeInTheDocument();
  });
});

describe('the fee of a split charged like a new session', () => {
  it.each([
    ['en', 'On this machine, the new part is charged like a new session, including any fee per usage.'],
    [
      'de',
      'An dieser Maschine wird der neue Abschnitt wie eine neue Sitzung abgerechnet, einschließlich einer Gebühr pro Nutzung.',
    ],
  ] as const)('is explained in %s when the split is chosen', (language, note) => {
    billing.charging = 'new-session';
    useTranslationState.setState({ language });
    mount({ target: 'Boat', mode: ProjectChangeMode.SPLIT });

    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it('is not mentioned for the whole session', () => {
    billing.charging = 'new-session';
    useTranslationState.setState({ language: 'en' });
    mount({ target: 'Boat' });

    expect(screen.queryByText(/charged like a new session/)).not.toBeInTheDocument();
  });
});
