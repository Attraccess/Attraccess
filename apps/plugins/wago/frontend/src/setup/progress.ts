import { SETUP_STEP_MINUTES, SETUP_STEPS, type SetupView } from '../../../shared/setup';

const TOTAL = SETUP_STEPS.reduce((sum, step) => sum + SETUP_STEP_MINUTES[step], 0);

/**
 * How far a setup is, from the typical duration of its steps. A step that takes longer than usual holds the bar shortly
 * before its end instead of pretending to be done with it.
 */
export function setupProgress(setup: Pick<SetupView, 'step' | 'stepStartedAt'>, now: number) {
  const index = SETUP_STEPS.indexOf(setup.step);
  const before = SETUP_STEPS.slice(0, index).reduce((sum, step) => sum + SETUP_STEP_MINUTES[step], 0);
  const spent = Math.max(0, (now - Date.parse(setup.stepStartedAt)) / 60_000);
  const done = before + Math.min(spent, SETUP_STEP_MINUTES[setup.step] * 0.95);
  return { percent: (done / TOTAL) * 100, minutes: Math.ceil(TOTAL - done) };
}
