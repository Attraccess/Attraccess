// @vitest-environment jsdom
// The battery notification levels in the settings: loaded, checked while typing (0 < critical < warning ≤ 100) and
// saved as stored.
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BatteryLevelsForm } from './settings/BatteryLevelsForm';
import { levelsProblem } from './settings/levelsProblem';

const api = vi.hoisted(() => ({ getBatteryLevels: vi.fn(), saveBatteryLevels: vi.fn() }));
vi.mock('./api', () => api);

configure({ testIdAttribute: 'data-cy' });

beforeEach(() => {
  api.getBatteryLevels.mockResolvedValue({ warningPercent: 20, criticalPercent: 10 });
  api.saveBatteryLevels.mockImplementation(async (levels) => levels);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('battery levels', () => {
  it.each([
    ['20', '10', null],
    ['100', '99', null],
    ['0', '10', 'warning'],
    ['101', '10', 'warning'],
    ['20', '0', 'critical'],
    ['20.5', '10', 'warning'],
    ['10', '10', 'order'],
    ['10', '20', 'order'],
  ] as const)('warning %s and critical %s: %s', (warning, critical, problem) => {
    expect(levelsProblem(warning, critical)).toBe(problem);
  });

  it('shows the stored levels, refuses a critical level above the low one and saves valid levels', async () => {
    const user = userEvent.setup();
    render(<BatteryLevelsForm />);
    const warning = await screen.findByTestId('matter-battery-warning');
    const critical = screen.getByTestId('matter-battery-critical');
    expect(warning).toHaveValue(20);
    expect(critical).toHaveValue(10);

    await user.clear(critical);
    await user.type(critical, '30');
    expect(screen.getByTestId('matter-battery-levels-save')).toBeDisabled();
    expect(screen.getByTestId('matter-battery-levels')).toHaveTextContent('must be higher than the critical');

    await user.clear(critical);
    await user.type(critical, '5');
    await user.clear(warning);
    await user.type(warning, '25');
    await user.click(screen.getByTestId('matter-battery-levels-save'));
    expect(api.saveBatteryLevels).toHaveBeenCalledWith({ warningPercent: 25, criticalPercent: 5 });
    await waitFor(() => expect(screen.getByTestId('matter-battery-levels-result')).toHaveTextContent('Levels saved'));
  });
});
