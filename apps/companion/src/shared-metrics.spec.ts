import { acquireMetrics, releaseMetrics, sharedMetricsAdapter } from './shared-metrics';
import { state } from './state';

jest.mock('./metrics', () => ({
  createMetricsAdapter: () => ({ start: jest.fn(() => Promise.resolve()), stop: jest.fn() }),
}));
jest.mock('./state', () => ({ state: { settings: { foregroundApp: true } } }));

it.each([true, false])('starts the adapter with the open program setting %s', async (foregroundApp) => {
  state.settings.foregroundApp = foregroundApp;
  await acquireMetrics();
  expect(sharedMetricsAdapter.start).toHaveBeenLastCalledWith(foregroundApp);
  releaseMetrics();
});
